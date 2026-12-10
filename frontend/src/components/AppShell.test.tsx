import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { admin, healthy, signedIn, signedOut } from '../test/auth';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const unauthenticated = {
  type: 'about:blank',
  title: 'Unauthorized',
  status: 401,
  code: 'UNAUTHENTICATED',
} as const;

async function logout() {
  const user = userEvent.setup();
  await user.click(await screen.findByText(admin.email));
  await user.click(await screen.findByText(messages.auth.logout));
}

describe('shell aplikasi', () => {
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

  it('401 di tengah sesi membersihkan cache dan mengarahkan ke /login?redirect=…', async () => {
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
    expect(router.state.location.search).toEqual({ redirect: '/' });
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });
});
