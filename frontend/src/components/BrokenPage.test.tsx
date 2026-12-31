import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { messages } from '../lib/messages';
import { openShell } from '../test/shell';
import { server } from '../test/server';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('halaman yang tidak bisa ditampilkan', () => {
  it('menyebut halaman yang rusak dalam bahasa aplikasi, dengan menu tetap di tempatnya', async () => {
    // React says every error a page throws.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // An answer no page expects, as an older page open during an update can get.
    const { router } = await openShell('/settings/company');
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ items: null })));
    await router.navigate({ to: '/finance/accounts' });

    expect(await screen.findByText(messages.brokenPage.title)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: messages.brokenPage.reload })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: messages.forbidden.home })).toHaveAttribute(
      'href',
      '/',
    );
    expect(screen.getByRole('navigation', { name: messages.nav.menu })).toBeInTheDocument();
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
  });

  it('menyebut alamat yang tidak ada halamannya, dengan menu tetap di tempatnya', async () => {
    await openShell('/sales/tidak-ada');

    expect(await screen.findByText(messages.unknownPage.title)).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: messages.nav.menu })).toBeInTheDocument();
  });
});
