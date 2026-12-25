import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { AccountMapping } from '../lib/api/client';
import { messages } from '../lib/messages';
import { accountMappingReader, admin, signedInAs, warehouseStaff } from '../test/auth';
import { account, openingEquity, ppnOut, receivables, retained } from '../test/fixtures';
import { expectFocusedMessage } from '../test/focus';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.accountMappings;

const reserved = account('3202', 'Laba Ditahan Dicadangkan');

const unmapped: AccountMapping = {
  code: 'RETAINED_EARNINGS',
  account: null,
  candidates: [retained, reserved],
  version: 0,
  locked: false,
};

const mapped: AccountMapping = { ...unmapped, account: retained, version: 1 };

async function openMappingsAs(me = admin, mapping = unmapped) {
  server.use(
    signedInAs(me),
    http.get('/api/v1/account-mappings', ({ response }) =>
      response(200).json({ items: [mapping] }),
    ),
  );
  const user = userEvent.setup();
  renderApp('/finance/account-mappings');
  await screen.findByRole('form', { name: text.codes[mapping.code].label });
  return { user };
}

// Every Simpan says which mapping it saves.
const saveButtons = /^Simpan /;

describe('Pemetaan Akun', () => {
  it('menunjuk Akun Laba Ditahan dari Akun yang sah saja', async () => {
    let sent: unknown;
    server.use(
      http.put('/api/v1/account-mappings/{code}', async ({ request, response }) => {
        sent = await request.json();
        return response(200).json({ ...unmapped, account: reserved, version: 1 });
      }),
    );
    const { user } = await openMappingsAs();

    const form = screen.getByRole('form', { name: text.codes.RETAINED_EARNINGS.label });
    expect(within(form).getByText(text.unmapped)).toBeInTheDocument();
    await user.click(
      within(form).getByRole('combobox', { name: text.codes.RETAINED_EARNINGS.label }),
    );
    expect(await screen.findByTitle('3201 · Laba Ditahan')).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(2);
    await user.click(screen.getByTitle('3202 · Laba Ditahan Dicadangkan'));
    await user.click(within(form).getByRole('button', { name: 'Simpan Laba Ditahan' }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveFocus();
    expect(sent).toEqual({ account_id: reserved.id, version: 0 });
  });

  it('memberi tahu bila pemetaan sudah diubah orang lain', async () => {
    server.use(
      http.put('/api/v1/account-mappings/{code}', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        }),
      ),
    );
    const { user } = await openMappingsAs(admin, mapped);

    const form = screen.getByRole('form', { name: text.codes.RETAINED_EARNINGS.label });
    await user.click(
      within(form).getByRole('combobox', { name: text.codes.RETAINED_EARNINGS.label }),
    );
    await user.click(await screen.findByTitle('3202 · Laba Ditahan Dicadangkan'));
    await user.click(within(form).getByRole('button', { name: saveButtons }));

    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
  });

  it('menampilkan pemetaan tanpa pemilih bagi yang hanya boleh membaca', async () => {
    await openMappingsAs(accountMappingReader, mapped);

    const form = screen.getByRole('form', { name: text.codes.RETAINED_EARNINGS.label });
    expect(within(form).getByText('3201 · Laba Ditahan')).toBeInTheDocument();
    expect(within(form).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(form).queryByRole('button', { name: saveButtons })).not.toBeInTheDocument();
  });

  it('menunjuk Piutang Usaha dan PPN Keluaran dari kandidat yang disaring server', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      http.get('/api/v1/account-mappings', ({ response }) =>
        response(200).json({
          items: [
            unmapped,
            { ...unmapped, code: 'AR_TRADE', candidates: [receivables] },
            { ...unmapped, code: 'PPN_OUT', candidates: [ppnOut] },
          ],
        }),
      ),
      http.put('/api/v1/account-mappings/{code}', async ({ params, request, response }) => {
        sent.push([params.code, await request.json()]);
        return response(200).json({
          ...unmapped,
          code: 'AR_TRADE',
          account: receivables,
          candidates: [receivables],
          version: 1,
        });
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/account-mappings');
    await screen.findByRole('form', { name: text.codes.PPN_OUT.label });

    const vat = screen.getByRole('form', { name: text.codes.PPN_OUT.label });
    expect(within(vat).getByText(text.codes.PPN_OUT.hint, { exact: false })).toBeInTheDocument();
    const form = screen.getByRole('form', { name: text.codes.AR_TRADE.label });
    await user.click(within(form).getByRole('combobox', { name: text.codes.AR_TRADE.label }));
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.click(await screen.findByTitle('1201 · Piutang Usaha'));
    await user.click(within(form).getByRole('button', { name: saveButtons }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual([['AR_TRADE', { account_id: receivables.id, version: 0 }]]);
  });

  it('menunjuk Ekuitas Saldo Awal dari kandidat bertipe Ekuitas', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      http.get('/api/v1/account-mappings', ({ response }) =>
        response(200).json({
          items: [{ ...unmapped, code: 'OPENING_BALANCE_EQUITY', candidates: [openingEquity] }],
        }),
      ),
      http.put('/api/v1/account-mappings/{code}', async ({ params, request, response }) => {
        sent.push([params.code, await request.json()]);
        return response(200).json({
          ...unmapped,
          code: 'OPENING_BALANCE_EQUITY',
          account: openingEquity,
          candidates: [openingEquity],
          version: 1,
        });
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/account-mappings');
    await screen.findByRole('form', { name: text.codes.OPENING_BALANCE_EQUITY.label });

    const form = screen.getByRole('form', { name: text.codes.OPENING_BALANCE_EQUITY.label });
    expect(
      within(form).getByText(text.codes.OPENING_BALANCE_EQUITY.hint, { exact: false }),
    ).toBeInTheDocument();
    await user.click(
      within(form).getByRole('combobox', { name: text.codes.OPENING_BALANCE_EQUITY.label }),
    );
    await user.click(await screen.findByTitle('3901 · Ekuitas Saldo Awal'));
    await user.click(within(form).getByRole('button', { name: saveButtons }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual([
      ['OPENING_BALANCE_EQUITY', { account_id: openingEquity.id, version: 0 }],
    ]);
  });

  it('menunjuk PPh 23 Dibayar Dimuka dari kandidat bertipe Aset', async () => {
    const prepaid = account('1301', 'PPh 23 Dibayar Dimuka');
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      http.get('/api/v1/account-mappings', ({ response }) =>
        response(200).json({
          items: [{ ...unmapped, code: 'PPH23_PREPAID', candidates: [prepaid] }],
        }),
      ),
      http.put('/api/v1/account-mappings/{code}', async ({ params, request, response }) => {
        sent.push([params.code, await request.json()]);
        return response(200).json({
          ...unmapped,
          code: 'PPH23_PREPAID',
          account: prepaid,
          candidates: [prepaid],
          version: 1,
        });
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/account-mappings');
    await screen.findByRole('form', { name: 'PPh 23 Dibayar Dimuka' });

    const form = screen.getByRole('form', { name: 'PPh 23 Dibayar Dimuka' });
    expect(
      within(form).getByText(text.codes.PPH23_PREPAID.hint, { exact: false }),
    ).toBeInTheDocument();
    await user.click(within(form).getByRole('combobox', { name: text.codes.PPH23_PREPAID.label }));
    await user.click(await screen.findByTitle('1301 · PPh 23 Dibayar Dimuka'));
    await user.click(within(form).getByRole('button', { name: saveButtons }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual([['PPH23_PREPAID', { account_id: prepaid.id, version: 0 }]]);
  });

  it('menunjuk Diskon Penjualan dari kandidat Pendapatan atau Beban', async () => {
    const discount = account('4201', 'Diskon Penjualan');
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      http.get('/api/v1/account-mappings', ({ response }) =>
        response(200).json({
          items: [{ ...unmapped, code: 'SALES_DISCOUNT', candidates: [discount] }],
        }),
      ),
      http.put('/api/v1/account-mappings/{code}', async ({ params, request, response }) => {
        sent.push([params.code, await request.json()]);
        return response(200).json({
          ...unmapped,
          code: 'SALES_DISCOUNT',
          account: discount,
          candidates: [discount],
          version: 1,
        });
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/account-mappings');
    await screen.findByRole('form', { name: 'Diskon Penjualan' });

    const form = screen.getByRole('form', { name: 'Diskon Penjualan' });
    expect(
      within(form).getByText(text.codes.SALES_DISCOUNT.hint, { exact: false }),
    ).toBeInTheDocument();
    await user.click(within(form).getByRole('combobox', { name: text.codes.SALES_DISCOUNT.label }));
    await user.click(await screen.findByTitle('4201 · Diskon Penjualan'));
    await user.click(within(form).getByRole('button', { name: saveButtons }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual([['SALES_DISCOUNT', { account_id: discount.id, version: 0 }]]);
  });

  it('menampilkan Piutang Usaha yang terkunci tanpa pemilih, juga bagi pengubah', async () => {
    await openMappingsAs(admin, {
      code: 'AR_TRADE',
      account: receivables,
      candidates: [receivables],
      version: 2,
      locked: true,
    });

    const form = screen.getByRole('form', { name: text.codes.AR_TRADE.label });
    expect(within(form).getByText('1201 · Piutang Usaha')).toBeInTheDocument();
    expect(within(form).getByText(text.locked)).toBeInTheDocument();
    expect(within(form).getByText(text.lockedHint)).toBeInTheDocument();
    expect(within(form).queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('menjelaskan bila Piutang Usaha terkunci saat hendak dipindah', async () => {
    server.use(
      http.put('/api/v1/account-mappings/{code}', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'ACCOUNT_MAPPING_LOCKED',
        }),
      ),
    );
    const { user } = await openMappingsAs(admin, mapped);

    const form = screen.getByRole('form', { name: text.codes.RETAINED_EARNINGS.label });
    await user.click(
      within(form).getByRole('combobox', { name: text.codes.RETAINED_EARNINGS.label }),
    );
    await user.click(await screen.findByTitle('3202 · Laba Ditahan Dicadangkan'));
    await user.click(within(form).getByRole('button', { name: saveButtons }));

    await expectFocusedMessage(text.lockedError);
  });

  it('muncul di menu Keuangan hanya bagi yang punya izin', async () => {
    await openMappingsAs();
    expect(await menuEntry(messages.nav.finance, messages.nav.accountMappings)).toBeInTheDocument();
  });

  it('tetap berjudul saat gagal dimuat, dan Coba lagi memuat pemetaannya', async () => {
    let requests = 0;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/account-mappings', ({ response }) => {
        requests += 1;
        return requests === 1
          ? response.untyped(new Response(null, { status: 500 }))
          : response(200).json({ items: [mapped] });
      }),
    );
    renderApp('/finance/account-mappings');
    const user = userEvent.setup();

    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: text.title })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: messages.retry }));
    expect(
      await screen.findByRole('form', { name: text.codes.RETAINED_EARNINGS.label }),
    ).toBeInTheDocument();
    expect(screen.queryByText(text.loadFailed)).not.toBeInTheDocument();
  });

  it('menolak halaman bagi yang tidak punya izin', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/finance/account-mappings');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.finance, messages.nav.accountMappings),
    ).not.toBeInTheDocument();
  });
});
