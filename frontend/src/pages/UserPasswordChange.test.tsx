import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, signedInAs, signedOut } from '../test/auth';
import { pagesWithoutData } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

// A User with a Temporary Password sees nothing but the change of it (ADR 0020).
const text = messages.password;
const pending: Me = { ...admin, must_change_password: true };

function serveCustomers(asked: string[] = []) {
  return http.get('/api/v1/customers', ({ request, response }) => {
    asked.push(request.url);
    return response(200).json({ items: [], total: 0 });
  });
}

async function openPending(path: string, ...handlers: Parameters<typeof server.use>) {
  server.use(...handlers, signedInAs(pending), pagesWithoutData);
  const user = userEvent.setup();
  const app = renderApp(path);
  await screen.findByRole('heading', { name: text.title });
  return { user, ...app };
}

async function changeIt(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(text.current), 'k7mq-x2fd-9aaz-hb4n');
  await user.type(screen.getByLabelText(text.new), 'kalimat sandi yang baru');
  await user.type(screen.getByLabelText(text.repeat), 'kalimat sandi yang baru');
  await user.click(screen.getByRole('button', { name: text.submit }));
}

describe('Wajib ganti Password sementara', () => {
  it('mengganti seluruh aplikasi sampai diganti, lalu membuka halaman yang dituju', async () => {
    const asked: string[] = [];
    const sent: unknown[] = [];
    let changed = false;
    const { user, router } = await openPending(
      '/sales/customers',
      serveCustomers(asked),
      http.put('/api/v1/me/password', async ({ request, response }) => {
        sent.push(await request.json());
        changed = true;
        return response(204).empty();
      }),
      http.get('/api/v1/me', ({ response }) =>
        response(200).json({ ...pending, must_change_password: !changed }),
      ),
    );
    expect(screen.getByText(text.temporaryHelp)).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: messages.nav.menu })).not.toBeInTheDocument();
    expect(asked).toEqual([]);
    await waitFor(() => {
      expect(screen.getByLabelText(text.current)).toHaveFocus();
    });
    await user.keyboard('{Control>}k{/Control}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await changeIt(user);

    expect(
      await screen.findByRole('heading', { name: messages.customers.title }),
    ).toBeInTheDocument();
    expect(sent).toEqual([
      { current_password: 'k7mq-x2fd-9aaz-hb4n', new_password: 'kalimat sandi yang baru' },
    ]);
    expect(router.state.location.pathname).toBe('/sales/customers');
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveFocus();
    });
  });

  it('memakai lembar halaman Masuk, dengan tanda perusahaan', async () => {
    await openPending(
      '/',
      http.get('/api/v1/sign-in-brand', ({ response }) =>
        response(200).json({ legal_name: 'PT Contoh Karangan' }),
      ),
    );

    expect(await screen.findByText('PT Contoh Karangan')).toBeInTheDocument();
  });

  it('juga mengganti halaman cetak', async () => {
    await openPending('/print/finance/trial-balance');

    expect(screen.getByText(text.temporaryHelp)).toBeInTheDocument();
  });

  it('menawarkan Keluar', async () => {
    let loggedOut = false;
    const { user, router } = await openPending(
      '/',
      http.post('/api/v1/auth/logout', ({ response }) => {
        loggedOut = true;
        server.use(signedOut);
        return response(204).empty();
      }),
    );

    await user.click(screen.getByRole('button', { name: messages.auth.logout }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
    expect(loggedOut).toBe(true);
  });

  it('muncul juga bila server menolak di tengah jalan', async () => {
    let asked = 0;
    server.use(
      http.get('/api/v1/me', ({ response }) => {
        asked += 1;
        return response(200).json(asked === 1 ? admin : pending);
      }),
      http.get('/api/v1/customers', ({ response }) =>
        response.untyped(
          HttpResponse.json(
            {
              type: 'about:blank',
              title: 'Forbidden',
              status: 403,
              code: 'PASSWORD_CHANGE_REQUIRED',
            },
            { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
          ),
        ),
      ),
      pagesWithoutData,
    );
    renderApp('/sales/customers');

    expect(await screen.findByText(text.temporaryHelp)).toBeInTheDocument();
  });
});
