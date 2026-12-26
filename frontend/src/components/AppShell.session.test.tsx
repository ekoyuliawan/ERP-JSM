import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { signedIn, signedOut } from '../test/auth';
import { deferred } from '../test/deferred';
import { findMainMenu, pagesWithoutData } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const customers = messages.nav.customers;

const sessionUnreadable = http.get('/api/v1/me', ({ response }) =>
  response.untyped(new HttpResponse(null, { status: 500 })),
);

// Its name also has the busy icon's while it loads.
const retryButton = () => screen.getByRole('button', { name: new RegExp(messages.retry) });
const findRetry = () => screen.findByRole('button', { name: messages.retry });

describe('sesi yang gagal dibaca', () => {
  it.each([
    ['server menjawab 500', sessionUnreadable],
    [
      'server tidak terjangkau',
      http.get('/api/v1/me', ({ response }) => response.untyped(HttpResponse.error())),
    ],
  ])('menampilkan pesan dan Coba lagi di halaman yang dibuka saat %s', async (_when, answer) => {
    server.use(answer);
    const { router } = renderApp('/sales/customers');

    expect(await screen.findByRole('alert')).toHaveTextContent(messages.sessionLoadFailed);
    expect(await findRetry()).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: customers })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(document.title).toBe(`${customers} · ${messages.appName}`);
    expect(router.state.location.pathname).toBe('/sales/customers');
  });

  it('membuka halamannya sesudah Coba lagi berhasil, dengan fokus di isi halaman', async () => {
    server.use(sessionUnreadable);
    const user = userEvent.setup();
    renderApp('/sales/customers');
    const retry = await findRetry();

    server.use(signedIn, pagesWithoutData);
    await user.click(retry);

    await findMainMenu();
    expect(screen.getByRole('heading', { level: 1, name: customers })).toBeInTheDocument();
    expect(screen.queryByText(messages.sessionLoadFailed)).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('menahan pesannya dan Coba lagi yang sibuk selagi memuat ulang, dan saat gagal lagi', async () => {
    const held = deferred();
    let requests = 0;
    server.use(
      http.get('/api/v1/me', async ({ response }) => {
        requests += 1;
        if (requests > 1) {
          await held.promise;
        }
        return response.untyped(new HttpResponse(null, { status: 500 }));
      }),
    );
    const user = userEvent.setup();
    renderApp('/sales/customers');

    await user.click(await findRetry());

    expect(retryButton()).toHaveClass('ant-btn-loading');
    expect(retryButton()).toHaveFocus();
    expect(screen.getByText(messages.sessionLoadFailed)).toBeInTheDocument();
    held.resolve();
    await waitFor(() => {
      expect(retryButton()).not.toHaveClass('ant-btn-loading');
    });
    expect(requests).toBe(2);
    expect(screen.getByText(messages.sessionLoadFailed)).toBeInTheDocument();
  });

  it('mengarahkan ke /login bila Coba lagi menjawab bahwa sesinya sudah berakhir', async () => {
    server.use(sessionUnreadable);
    const user = userEvent.setup();
    const { router } = renderApp('/sales/customers');
    const retry = await findRetry();

    server.use(signedOut);
    await user.click(retry);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
    expect(router.state.location.search).toEqual({ redirect: '/sales/customers' });
  });

  it('tidak sempat menampilkan pesan gagal bila sesinya memang sudah berakhir', async () => {
    server.use(signedOut);
    let shown = false;
    const watcher = new MutationObserver(() => {
      shown ||= screen.queryByText(messages.sessionLoadFailed) !== null;
    });
    watcher.observe(document.body, { childList: true, subtree: true });
    renderApp('/sales/customers');

    expect(await screen.findByLabelText(messages.auth.emailLabel)).toBeInTheDocument();
    watcher.disconnect();
    expect(shown).toBe(false);
  });

  it.each([
    ['Ctrl K', '{Control>}k{/Control}'],
    ['?', '?'],
  ])('tidak membuka dialog karena %s ditekan sebelum sesinya terbaca', async (_name, keys) => {
    const held = deferred();
    server.use(
      http.get('/api/v1/me', async ({ response }) => {
        await held.promise;
        return response.untyped(new HttpResponse(null, { status: 500 }));
      }),
    );
    const user = userEvent.setup();
    renderApp('/sales/customers');

    // While it loads, then while it has failed.
    await waitFor(() => {
      expect(document.querySelector('.ant-spin')).toBeInTheDocument();
    });
    await user.keyboard(keys);
    held.resolve();
    const retry = await findRetry();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.keyboard(keys);
    server.use(signedIn, pagesWithoutData);
    await user.click(retry);

    await findMainMenu();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
