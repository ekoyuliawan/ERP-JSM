import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { SignInBrand } from '../lib/api/client';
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

function brand(answer: SignInBrand) {
  return http.get('/api/v1/sign-in-brand', ({ response }) => response(200).json(answer));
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

  it('memuat logo, nama perusahaan, lalu nama aplikasi, tanpa Session', async () => {
    server.use(brand({ legal_name: 'PT Contoh Karangan', logo_version: 'v1' }));
    const { container } = renderApp('/login');

    const name = await screen.findByText('PT Contoh Karangan');
    const logo = container.querySelector('img');
    expect(logo).toHaveAttribute('src', '/api/v1/sign-in-brand/logo?v=v1');
    expect(logo).toHaveAttribute('alt', '');
    expect(logo?.compareDocumentPosition(name)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(name.compareDocumentPosition(screen.getByText(messages.appName))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.getByText(messages.appName)).toBeVisible();
  });

  it.each([
    ['belum diunggah', { legal_name: 'PT Contoh Karangan' }, false],
    ['gagal dimuat', { legal_name: 'PT Contoh Karangan', logo_version: 'rusak' }, true],
  ])('menampilkan nama perusahaan saja bila logonya %s', async (_, answer, broken) => {
    server.use(brand(answer));
    const { container } = renderApp('/login');

    expect(await screen.findByText(answer.legal_name)).toBeInTheDocument();
    if (broken) {
      // jsdom loads no picture: the failure is told to it.
      fireEvent.error(container.querySelector('img') ?? document.body);
    }

    expect(container.querySelector('img')).not.toBeInTheDocument();
  });

  it.each([
    [
      'gagal',
      true,
      http.get('/api/v1/sign-in-brand', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
    ],
    [
      'belum menjawab',
      // Its name would move under a company's name, so it waits.
      false,
      http.get('/api/v1/sign-in-brand', () => new Promise<never>(() => undefined)),
    ],
  ])('tetap bisa dipakai masuk bila tanda perusahaan %s', async (_, named, handler) => {
    server.use(
      handler,
      http.post('/api/v1/auth/login', ({ response }) => response(200).json(admin)),
      signedIn,
      healthy,
    );
    const { router } = renderApp('/login');

    expect(await screen.findByLabelText(messages.auth.emailLabel)).toHaveFocus();
    await waitFor(() => {
      const application = screen.getByText(messages.appName);
      if (named) {
        expect(application).toBeVisible();
      } else {
        expect(application).not.toBeVisible();
      }
    });
    await submitLogin(admin.email, password);

    await waitFor(() => {
      expect(router.state.location.href).toBe('/');
    });
  });

  it('menahan nama aplikasi selama tanda perusahaan masih dicoba ulang', async () => {
    let asked = 0;
    server.use(
      http.get('/api/v1/sign-in-brand', ({ response }) => {
        asked += 1;
        return asked === 1
          ? response.untyped(new HttpResponse(null, { status: 500 }))
          : new Promise<never>(() => undefined);
      }),
    );
    renderApp('/login', { retry: 1 });

    await waitFor(
      () => {
        expect(asked).toBe(2);
      },
      { timeout: 4000 },
    );
    expect(screen.getByText(messages.appName)).not.toBeVisible();
  });

  it('memvalidasi email sebelum mengirim', async () => {
    renderApp('/login');

    await submitLogin('bukan-email', password);

    expect(await screen.findByText(messages.auth.emailInvalid)).toBeInTheDocument();
  });

  it('menyebut Email yang kosong wajib diisi, bukan tidak valid', async () => {
    const user = userEvent.setup();
    renderApp('/login');

    await user.click(await screen.findByRole('button', { name: messages.auth.submit }));

    expect(await screen.findByText(messages.auth.emailRequired)).toBeInTheDocument();
    expect(screen.queryByText(messages.auth.emailInvalid)).not.toBeInTheDocument();
  });
});
