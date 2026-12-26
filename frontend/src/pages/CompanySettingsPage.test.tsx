import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { CompanySettings } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, healthy, settingsReader, signedInAs, warehouseStaff } from '../test/auth';
import { menuEntry, visit } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const settings: CompanySettings = {
  legal_name: 'PT Jaya Sentosa Makmur',
  npwp: '0123456789012345',
  nitku: '0123456789012345000001',
  address: 'Jl. Industri No. 7, Bekasi',
  base_currency_code: 'IDR',
  fiscal_year_start_month: 1,
  fiscal_year_start_month_locked: false,
  version: 3,
  updated_at: '2026-12-01T02:00:00Z',
  updated_by: { id: admin.id, email: admin.email, name: admin.name },
};

const companySettings = http.get('/api/v1/company-settings', ({ response }) =>
  response(200).json(settings),
);

const forbidden = http.get('/api/v1/company-settings', ({ response }) =>
  response(403).json({
    type: 'about:blank',
    title: 'Forbidden',
    status: 403,
    code: 'PERMISSION_DENIED',
  }),
);

describe('Pengaturan Perusahaan', () => {
  it('menu tersembunyi bagi User tanpa company_settings.read', async () => {
    server.use(signedInAs(warehouseStaff), healthy);
    renderApp('/');

    expect(await screen.findByRole('button', { name: warehouseStaff.name })).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.settings, messages.nav.companySettings),
    ).not.toBeInTheDocument();
  });

  it('berjudul h1 selama dimuat dan saat gagal, dan Coba lagi memuat formnya', async () => {
    let requests = 0;
    server.use(
      signedInAs(settingsReader),
      http.get('/api/v1/company-settings', ({ response }) => {
        requests += 1;
        return requests === 1
          ? response.untyped(new Response(null, { status: 500 }))
          : response(200).json(settings);
      }),
    );
    renderApp('/settings/company');
    const title = () =>
      screen.getByRole('heading', { level: 1, name: messages.companySettings.title });

    expect(
      await screen.findByRole('heading', { level: 1, name: messages.companySettings.title }),
    ).toBeInTheDocument();
    expect(await screen.findByText(messages.companySettings.loadFailed)).toBeInTheDocument();
    expect(title()).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: messages.retry }));
    expect(await screen.findByDisplayValue(settings.legal_name)).toBeInTheDocument();
  });

  it('berjudul h1 di atas formnya', async () => {
    server.use(signedInAs(settingsReader), companySettings);
    renderApp('/settings/company');

    expect(await screen.findByDisplayValue(settings.legal_name)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: messages.companySettings.title }),
    ).toBeInTheDocument();
  });

  it('menu membuka halaman bagi User dengan company_settings.read', async () => {
    server.use(signedInAs(settingsReader), healthy, companySettings);
    const { router } = renderApp('/');

    await visit(userEvent.setup(), messages.nav.settings, messages.nav.companySettings);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/settings/company');
    });
    expect(await screen.findByDisplayValue(settings.legal_name)).toBeInTheDocument();
  });

  it('menyebut nama User yang terakhir mengubah', async () => {
    server.use(signedInAs(settingsReader), companySettings);
    renderApp('/settings/company');

    expect(await screen.findByText(new RegExp(`oleh ${admin.name}$`))).toBeInTheDocument();
  });

  it('navigasi langsung tanpa company_settings.read menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/settings/company');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(screen.queryByDisplayValue(settings.legal_name)).not.toBeInTheDocument();
  });

  it('403 dari server (Permission dicabut di tengah Session) menampilkan 403', async () => {
    server.use(signedInAs(settingsReader), forbidden);
    renderApp('/settings/company');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
  });

  it('User dengan read saja melihat form disabled tanpa tombol Simpan', async () => {
    server.use(signedInAs(settingsReader), companySettings);
    renderApp('/settings/company');

    const form = await screen.findByRole('form', { name: messages.companySettings.title });
    const expected: [string, string][] = [
      [messages.companySettings.legalNameLabel, settings.legal_name],
      [messages.companySettings.npwpLabel, settings.npwp],
      [messages.companySettings.nitkuLabel, settings.nitku ?? ''],
      [messages.companySettings.addressLabel, settings.address],
      [messages.companySettings.baseCurrencyLabel, settings.base_currency_code],
    ];
    for (const [label, value] of expected) {
      const field = within(form).getByLabelText(label);
      expect(field).toHaveValue(value);
      expect(field).toBeDisabled();
    }
    expect(within(form).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText(admin.name, { exact: false })).toBeInTheDocument();
  });

  it('Base Currency tampil read-only dengan keterangannya', async () => {
    server.use(signedInAs(admin), companySettings);
    renderApp('/settings/company');

    const baseCurrency = await screen.findByLabelText(messages.companySettings.baseCurrencyLabel);
    expect(baseCurrency).toHaveAttribute('readonly');
    expect(screen.getByText(messages.companySettings.baseCurrencyHelp)).toBeInTheDocument();
  });
});
