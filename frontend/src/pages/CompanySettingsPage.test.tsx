import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { CompanySettings } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, healthy, settingsReader, signedInAs, warehouseStaff } from '../test/auth';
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
  updated_by: { id: admin.id, email: admin.email },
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

function menuEntry() {
  return screen.queryByRole('menuitem', { name: messages.nav.companySettings });
}

describe('Pengaturan Perusahaan', () => {
  it('menu tersembunyi bagi User tanpa company_settings.read', async () => {
    server.use(signedInAs(warehouseStaff), healthy);
    renderApp('/');

    expect(await screen.findByText(warehouseStaff.email)).toBeInTheDocument();
    expect(menuEntry()).not.toBeInTheDocument();
  });

  it('menu membuka halaman bagi User dengan company_settings.read', async () => {
    server.use(signedInAs(settingsReader), healthy, companySettings);
    const { router } = renderApp('/');

    const entry = await screen.findByRole('menuitem', { name: messages.nav.companySettings });
    await userEvent.setup().click(within(entry).getByRole('link'));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/settings/company');
    });
    expect(await screen.findByDisplayValue(settings.legal_name)).toBeInTheDocument();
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
    expect(screen.getByText(admin.email, { exact: false })).toBeInTheDocument();
  });

  it('Base Currency tampil read-only dengan keterangannya', async () => {
    server.use(signedInAs(admin), companySettings);
    renderApp('/settings/company');

    const baseCurrency = await screen.findByLabelText(messages.companySettings.baseCurrencyLabel);
    expect(baseCurrency).toHaveAttribute('readonly');
    expect(screen.getByText(messages.companySettings.baseCurrencyHelp)).toBeInTheDocument();
  });
});
