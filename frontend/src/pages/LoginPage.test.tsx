import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { admin, healthy, signedIn, accountButton } from '../test/auth';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const password = 'kata-sandi-admin-yang-panjang';

async function submitLogin(email: string, pass: string) {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText(messages.auth.emailLabel), email);
  await user.type(screen.getByLabelText(messages.auth.passwordLabel), pass);
  await user.click(screen.getByRole('button', { name: messages.auth.submit }));
}

describe('halaman login', () => {
  it('kembali ke lokasi redirect setelah login berhasil', async () => {
    server.use(
      http.post('/api/v1/auth/login', ({ response }) => response(200).json(admin)),
      signedIn,
      healthy,
    );
    const { router } = renderApp('/login?redirect=%2F%3Fdari%3Dlogin');

    await submitLogin(admin.email, password);

    await waitFor(() => {
      expect(router.state.location.href).toBe('/?dari=login');
    });
    expect(await screen.findByRole('button', { name: accountButton })).toBeInTheDocument();
  });

  it.each([
    ['URL absolut', 'https://jahat.example/curi'],
    ['URL tanpa skema', '//jahat.example/curi'],
    ['backslash', '/\\jahat.example/curi'],
  ])('mengabaikan redirect eksternal (%s)', async (_, redirect) => {
    server.use(
      http.post('/api/v1/auth/login', ({ response }) => response(200).json(admin)),
      signedIn,
      healthy,
    );
    const { router } = renderApp(`/login?redirect=${encodeURIComponent(redirect)}`);

    await submitLogin(admin.email, password);

    await waitFor(() => {
      expect(router.state.location.href).toBe('/');
    });
  });

  it('menampilkan pesan generik saat kredensial salah', async () => {
    server.use(
      http.post('/api/v1/auth/login', ({ response }) =>
        response(401).json({
          type: 'about:blank',
          title: 'Unauthorized',
          status: 401,
          code: 'INVALID_CREDENTIALS',
        }),
      ),
    );
    const { router } = renderApp('/login');

    await submitLogin(admin.email, 'password-yang-salah');

    const message = await screen.findByText(messages.auth.invalidCredentials);
    // The button that was pressed is not where the answer is: the focus goes to the message.
    await waitFor(() => {
      expect(message).toBeVisible();
      expect(document.activeElement).toContainElement(message);
    });
    expect(document.activeElement).not.toBe(document.body);
    expect(router.state.location.pathname).toBe('/login');
  });

  it('menandai kedua isian wajib sebelum dikirim', async () => {
    renderApp('/login');

    expect(await screen.findByLabelText(messages.auth.emailLabel)).toBeRequired();
    expect(screen.getByLabelText(messages.auth.passwordLabel)).toBeRequired();
  });

  it('dibuka dengan fokus di isian Email', async () => {
    renderApp('/login');

    expect(await screen.findByLabelText(messages.auth.emailLabel)).toHaveFocus();
  });

  it('menyebut siapa yang dihubungi bila lupa password', async () => {
    renderApp('/login');

    expect(await screen.findByText(messages.auth.forgotPassword)).toBeInTheDocument();
  });

  it('memvalidasi email sebelum mengirim', async () => {
    renderApp('/login');

    await submitLogin('bukan-email', password);

    expect(await screen.findByText(messages.auth.emailInvalid)).toBeInTheDocument();
  });
});
