import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import {
  admin,
  healthy,
  signedIn,
  signedInAs,
  signedOut,
  unauthenticated,
  accountButton,
} from '../test/auth';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

async function logout() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: accountButton }));
  await user.click(await screen.findByText(messages.auth.logout));
}

describe('shell aplikasi', () => {
  it('menandai User dengan inisial dan namanya, dan menyebut nama serta emailnya di menunya', async () => {
    server.use(signedIn, healthy);
    const user = userEvent.setup();
    renderApp('/');

    const account = await screen.findByRole('button', { name: accountButton });
    expect(account.querySelector('[data-initials="SR"]')).toBeInTheDocument();
    expect(account).toHaveTextContent(admin.name);
    await user.click(account);

    expect(await screen.findByText(admin.email)).toBeInTheDocument();
    expect(screen.getAllByText(admin.name)).toHaveLength(2);
  });

  const role = (name: string, isSystem = false) => ({
    id: `0190f1d2-7a3b-7c4d-8e5f-${name.length.toString(16).padStart(12, '0')}`,
    name,
    is_system: isSystem,
  });

  it.each([
    ['satu Role', [role('Akuntan')], 'Akuntan'],
    ['lebih dari satu Role', [role('Akuntan'), role('Kasir Kantor')], 'Akuntan dan 1 lainnya'],
    ['Role Administrator', [role('ADMINISTRATOR', true)], 'Administrator'],
  ])('menyebut %s di bawah nama User', async (_case, roles, shown) => {
    server.use(signedInAs({ ...admin, roles }), healthy);
    renderApp('/');

    const account = await screen.findByRole('button', { name: accountButton });

    expect(within(account).getByText(shown)).toBeInTheDocument();
    expect(account).toHaveAccessibleName(`${admin.name}, ${shown}`);
  });

  it('menyebut Role pemiliknya di halaman yang tidak boleh dibuka, dengan jalan ke Beranda', async () => {
    server.use(signedInAs({ ...admin, permissions: [], roles: [role('Kasir Kantor')] }), healthy);
    renderApp('/settings/users');

    expect(await screen.findByText(messages.forbidden.roles('Kasir Kantor'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: messages.forbidden.home })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('menampilkan User yang login dan kembali ke /login setelah logout', async () => {
    server.use(
      signedIn,
      healthy,
      http.post('/api/v1/auth/logout', ({ response }) => response(204).empty()),
    );
    const { router } = renderApp('/');

    await logout();

    await waitFor(() => {
      expect(router.state.location.href).toBe('/login');
    });
    expect(await screen.findByLabelText(messages.auth.emailLabel)).toBeInTheDocument();
  });

  it('mengarahkan ke /login dengan redirect saat belum login', async () => {
    server.use(signedOut, healthy);
    const { router } = renderApp('/?dari=bookmark');

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
    expect(router.state.location.search).toEqual({ redirect: '/?dari=bookmark' });
  });

  it('401 di halaman tanpa bingkai membersihkan cache dan mengarahkan ke /login?redirect=…', async () => {
    server.use(
      signedIn,
      http.get('/api/v1/reports/trial-balance', ({ response }) =>
        response.untyped(HttpResponse.json(unauthenticated, { status: 401 })),
      ),
    );
    const { router, queryClient } = renderApp('/print/finance/trial-balance');

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
    expect(router.state.location.search).toEqual({ redirect: '/print/finance/trial-balance' });
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('Keluar dengan sesi yang sudah habis tetap ke /login, dengan cache bersih', async () => {
    server.use(
      signedIn,
      healthy,
      http.post('/api/v1/auth/logout', ({ response }) => response(401).json(unauthenticated)),
    );
    const { router, queryClient } = renderApp('/');

    await logout();

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });
});
