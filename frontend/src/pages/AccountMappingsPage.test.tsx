import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { HttpResponse, http as anyRequest } from 'msw';
import { describe, expect, it } from 'vitest';

import type { AccountMapping } from '../lib/api/client';
import { messages } from '../lib/messages';
import { deferred } from '../test/deferred';
import { accountMappingReader, admin, signedInAs, warehouseStaff } from '../test/auth';
import { account, openingEquity, ppnOut, receivables, retained } from '../test/fixtures';
import { expectFocusedMessage } from '../test/focus';
import { menuEntry, pagesWithoutData } from '../test/menu';
import { reconnectAndSettle } from '../test/reconnect';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { answer, expectNoQuestion, leave, unsavedQuestion } from '../test/unsavedChanges';

const text = messages.accountMappings;

const reserved = account('3202', 'Laba Ditahan Dicadangkan');
const payables = account('2001', 'Utang Usaha');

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
  const { router } = renderApp('/finance/account-mappings');
  await screen.findByRole('form', { name: text.codes[mapping.code].label });
  return { user, router };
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
    expect(await screen.findByTitle('3201 — Laba Ditahan')).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(2);
    await user.click(screen.getByTitle('3202 — Laba Ditahan Dicadangkan'));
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
    await user.click(await screen.findByTitle('3202 — Laba Ditahan Dicadangkan'));
    await user.click(within(form).getByRole('button', { name: saveButtons }));

    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
  });

  it('menampilkan pemetaan tanpa pemilih bagi yang hanya boleh membaca', async () => {
    await openMappingsAs(accountMappingReader, mapped);

    const form = screen.getByRole('form', { name: text.codes.RETAINED_EARNINGS.label });
    expect(within(form).getByText('3201 — Laba Ditahan')).toBeInTheDocument();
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
    await user.click(await screen.findByTitle('1201 — Piutang Usaha'));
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
    await user.click(await screen.findByTitle('3901 — Ekuitas Saldo Awal'));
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
    await user.click(await screen.findByTitle('1301 — PPh 23 Dibayar Dimuka'));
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
    await user.click(await screen.findByTitle('4201 — Diskon Penjualan'));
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
    expect(within(form).getByText('1201 — Piutang Usaha')).toBeInTheDocument();
    expect(within(form).getByText(text.locked)).toBeInTheDocument();
    expect(within(form).getByText(text.lockedHint('Piutang Usaha'))).toBeInTheDocument();
    expect(within(form).queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('menyebut Utang Usaha pada pemetaannya yang terkunci', async () => {
    await openMappingsAs(admin, {
      code: 'AP_TRADE',
      account: payables,
      candidates: [payables],
      version: 2,
      locked: true,
    });

    const form = screen.getByRole('form', { name: 'Utang Usaha' });
    expect(within(form).getByText(text.lockedHint('Utang Usaha'))).toBeInTheDocument();
    expect(within(form).queryByRole('combobox')).not.toBeInTheDocument();
  });

  it.each([
    ['AP_TRADE', 'Utang Usaha', payables],
    ['PPN_IN', 'PPN Masukan', account('1401', 'PPN Masukan')],
    ['PPH23_PAYABLE', 'Utang PPh 23', account('2110', 'Utang PPh 23')],
    ['PURCHASE_DISCOUNT', 'Potongan Pembelian', account('4301', 'Potongan Pembelian')],
    ['PURCHASE_DEPOSIT', 'Uang Muka Pembelian', account('1402', 'Uang Muka Pembelian')],
    ['SALES_DEPOSIT', 'Uang Muka Penjualan', account('2201', 'Uang Muka Penjualan')],
  ] as const)('menunjuk %s sebagai %s', async (code, label, target) => {
    const sent: unknown[] = [];
    const mapping: AccountMapping = { ...unmapped, code, candidates: [target] };
    server.use(
      signedInAs(admin),
      http.get('/api/v1/account-mappings', ({ response }) =>
        response(200).json({ items: [mapping] }),
      ),
      http.put('/api/v1/account-mappings/{code}', async ({ params, request, response }) => {
        sent.push([params.code, await request.json()]);
        return response(200).json({ ...mapping, account: target, version: 1 });
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/account-mappings');
    const form = await screen.findByRole('form', { name: label });

    expect(within(form).getByText(text.codes[code].hint, { exact: false })).toBeInTheDocument();
    await user.click(within(form).getByRole('combobox', { name: label }));
    await user.click(await screen.findByTitle(`${target.code} — ${target.name}`));
    await user.click(within(form).getByRole('button', { name: `Simpan ${label}` }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual([[code, { account_id: target.id, version: 0 }]]);
  });

  it('menjelaskan bila Utang Usaha terkunci saat hendak dipindah', async () => {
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
    const other = account('2002', 'Utang Usaha Lain');
    const { user } = await openMappingsAs(admin, {
      code: 'AP_TRADE',
      account: payables,
      candidates: [payables, other],
      version: 1,
      locked: false,
    });

    const form = screen.getByRole('form', { name: 'Utang Usaha' });
    await user.click(within(form).getByRole('combobox', { name: 'Utang Usaha' }));
    await user.click(await screen.findByTitle('2002 — Utang Usaha Lain'));
    await user.click(within(form).getByRole('button', { name: saveButtons }));

    await expectFocusedMessage(text.lockedError('Utang Usaha'));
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

describe('Pemetaan Akun yang belum disimpan', () => {
  const retainedForm = () => screen.getByRole('form', { name: text.codes.RETAINED_EARNINGS.label });

  async function choose(user: UserEvent, form: HTMLElement, option: string) {
    await user.click(within(form).getByRole('combobox'));
    // The closed list of an earlier choice stays in the page, so the last one is the open one.
    const found = await screen.findAllByTitle(option);
    const last = found.at(-1);
    if (last === undefined) {
      throw new Error(`no option ${option}`);
    }
    await user.click(last);
  }

  const chooseReserved = (user: UserEvent) =>
    choose(user, retainedForm(), '3202 — Laba Ditahan Dicadangkan');

  it('bertanya sebelum pilihan Akun hilang karena pindah halaman', async () => {
    server.use(pagesWithoutData);
    const { user, router } = await openMappingsAs(admin, mapped);
    await chooseReserved(user);

    leave(router, '/sales/customers');
    await answer(user, 'stay');
    expect(within(retainedForm()).getByRole('button', { name: saveButtons })).toBeEnabled();
    expect(window.location.pathname).toBe('/finance/account-mappings');

    leave(router, '/sales/customers');
    await answer(user, 'discard');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
  });

  it('tidak bertanya bila pilihannya dikembalikan ke Akun yang tersimpan', async () => {
    server.use(pagesWithoutData);
    const { user, router } = await openMappingsAs(admin, mapped);
    await chooseReserved(user);
    await choose(user, retainedForm(), '3201 — Laba Ditahan');

    leave(router, '/sales/customers');

    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    expectNoQuestion();
  });

  /** Retained earnings and Piutang Usaha, both mapped, with a save the server has yet to answer. */
  async function saveHeld(status: 200 | 409) {
    const held = deferred();
    const piutang: AccountMapping = {
      ...mapped,
      code: 'AR_TRADE',
      candidates: [receivables, openingEquity],
      account: receivables,
    };
    let items = [mapped, piutang];
    server.use(
      signedInAs(admin),
      http.get('/api/v1/account-mappings', ({ response }) => response(200).json({ items })),
      http.put('/api/v1/account-mappings/{code}', async ({ response }) => {
        await held.promise;
        if (status === 409) {
          return response(409).json({
            type: 'about:blank',
            title: 'Conflict',
            status: 409,
            code: 'VERSION_CONFLICT',
          });
        }
        const saved = { ...mapped, account: reserved, version: 2 };
        items = [saved, piutang];
        return response(200).json(saved);
      }),
      pagesWithoutData,
    );
    const user = userEvent.setup();
    const { router, queryClient } = renderApp('/finance/account-mappings');
    await screen.findByRole('form', { name: text.codes.AR_TRADE.label });
    await chooseReserved(user);
    const piutangForm = () => screen.getByRole('form', { name: text.codes.AR_TRADE.label });
    const finish = async () => {
      held.resolve();
      await waitFor(() => {
        expect(queryClient.isMutating()).toBe(0);
      });
    };
    return { user, router, piutangForm, finish };
  }

  const saveRetained = (user: UserEvent) =>
    user.click(within(retainedForm()).getByRole('button', { name: saveButtons }));

  it('meneruskan perpindahan yang ditahan bila simpanannya lalu berhasil', async () => {
    const { user, router, finish } = await saveHeld(200);
    await saveRetained(user);
    leave(router, '/sales/customers');
    await unsavedQuestion();

    await finish();

    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    await waitFor(expectNoQuestion);
  });

  it('tetap bertanya sesudah satu pemetaan tersimpan selama pemetaan lain belum', async () => {
    const { user, router, piutangForm, finish } = await saveHeld(200);
    await choose(user, piutangForm(), `${openingEquity.code} — ${openingEquity.name}`);
    await saveRetained(user);
    leave(router, '/sales/customers');
    await unsavedQuestion();

    await finish();

    await answer(user, 'stay');
    expect(window.location.pathname).toBe('/finance/account-mappings');
    expect(within(piutangForm()).getByRole('button', { name: saveButtons })).toBeEnabled();
  });

  it('tetap bertanya bila simpanan yang ditunggu ditolak', async () => {
    const { user, router, finish } = await saveHeld(409);
    await saveRetained(user);
    leave(router, '/sales/customers');
    await unsavedQuestion();

    await finish();

    expect(await unsavedQuestion()).toBeInTheDocument();
    expect(window.location.pathname).toBe('/finance/account-mappings');
  });

  /** Saves the chosen Akun to a server that answers `put`, and refuses every read after it. */
  async function saveThenFailToReload(put: 200 | 403, get: 403 | 500) {
    server.use(pagesWithoutData);
    const { user, router } = await openMappingsAs(admin, mapped);
    const problem = <Code extends string>(status: number, code: Code) => ({
      type: 'about:blank',
      title: 'Gagal',
      status,
      code,
    });
    server.use(
      http.put('/api/v1/account-mappings/{code}', ({ response }) =>
        put === 200
          ? response(200).json({ ...mapped, account: reserved, version: 2 })
          : response(403).json(problem(403, 'PERMISSION_DENIED')),
      ),
      anyRequest.get('*/api/v1/account-mappings', () =>
        HttpResponse.json(problem(get, get === 403 ? 'PERMISSION_DENIED' : 'INTERNAL_ERROR'), {
          status: get,
        }),
      ),
    );
    await chooseReserved(user);
    await saveRetained(user);
    return { router };
  }

  it('tidak bertanya sesudah simpan berhasil, juga bila muat ulangnya gagal', async () => {
    const { router } = await saveThenFailToReload(200, 500);
    expect(await screen.findByText(text.saved)).toBeInTheDocument();

    leave(router, '/sales/customers');

    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    expectNoQuestion();
  });

  it('tidak menahan perpindahan bila izinnya dicabut di tengah jalan', async () => {
    const { router } = await saveThenFailToReload(403, 403);
    await waitFor(() => {
      expect(screen.queryByRole('form')).not.toBeInTheDocument();
    });

    leave(router, '/sales/customers');

    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
  });

  const cadangan = account('3203', 'Laba Ditahan Lain');
  const current: AccountMapping = { ...mapped, candidates: [retained, reserved, cadangan] };
  const piutang: AccountMapping = {
    ...mapped,
    code: 'AR_TRADE',
    candidates: [receivables, openingEquity],
    account: receivables,
  };
  const theirs: AccountMapping = { ...current, account: cadangan, version: 2 };
  const reservedLabel = '3202 — Laba Ditahan Dicadangkan';
  const theirLabel = '3203 — Laba Ditahan Lain';
  const piutangForm = () => screen.getByRole('form', { name: text.codes.AR_TRADE.label });

  async function openBoth() {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/account-mappings', ({ response }) =>
        response(200).json({ items: [current, piutang] }),
      ),
      pagesWithoutData,
    );
    const user = userEvent.setup();
    const { router, queryClient } = renderApp('/finance/account-mappings');
    await screen.findByRole('form', { name: text.codes.AR_TRADE.label });
    return { user, router, queryClient };
  }

  /** Someone else maps retained earnings anew, and every save of ours is refused as a conflict. */
  function changedByAnother() {
    const sent: unknown[] = [];
    server.use(
      http.get('/api/v1/account-mappings', ({ response }) =>
        response(200).json({ items: [theirs, piutang] }),
      ),
      http.put('/api/v1/account-mappings/{code}', async ({ request, response }) => {
        sent.push(await request.json());
        return response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        });
      }),
    );
    return sent;
  }

  it('pilihan bertahan saat versi baru datang, dan setiap Simpan mengirim versi awalnya', async () => {
    const { user, router, queryClient } = await openBoth();
    await chooseReserved(user);
    const sent = changedByAnother();

    await reconnectAndSettle(queryClient);
    expect(within(retainedForm()).getByTitle(reservedLabel)).toBeInTheDocument();

    await saveRetained(user);
    await expectFocusedMessage(text.conflict);
    expect(within(retainedForm()).getByTitle(reservedLabel)).toBeInTheDocument();

    await saveRetained(user);
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent).toEqual([
      { account_id: reserved.id, version: 1 },
      { account_id: reserved.id, version: 1 },
    ]);
    leave(router, '/sales/customers');
    await unsavedQuestion();
  });

  it('Muat ulang membuang hanya pilihan yang bentrok, dan Simpan sesudahnya mengirim versi terbaru', async () => {
    const { user } = await openBoth();
    await chooseReserved(user);
    await choose(user, piutangForm(), `${openingEquity.code} — ${openingEquity.name}`);
    const sent = changedByAnother();
    await saveRetained(user);
    await expectFocusedMessage(text.conflict);

    await user.click(screen.getByRole('button', { name: messages.openLatest }));

    await waitFor(() => {
      expect(within(retainedForm()).getByTitle(theirLabel)).toBeInTheDocument();
    });
    expect(screen.queryByText(text.conflict)).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveFocus();
    expect(
      within(piutangForm()).getByTitle(`${openingEquity.code} — ${openingEquity.name}`),
    ).toBeInTheDocument();

    await chooseReserved(user);
    await saveRetained(user);
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]).toEqual({ account_id: reserved.id, version: 2 });
  });

  it('Muat ulang yang gagal membiarkan pilihannya dan pesannya', async () => {
    const { user } = await openBoth();
    await chooseReserved(user);
    changedByAnother();
    await saveRetained(user);
    await expectFocusedMessage(text.conflict);
    server.use(
      anyRequest.get('*/api/v1/account-mappings', () => new HttpResponse(null, { status: 500 })),
    );

    await user.click(screen.getByRole('button', { name: messages.openLatest }));

    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(within(retainedForm()).getByTitle(reservedLabel)).toBeInTheDocument();
    expect(screen.getByText(text.conflict)).toBeInTheDocument();
  });

  it('tanpa pilihan yang belum disimpan, data terbaru langsung tampil dan versinya yang dikirim', async () => {
    const { user, router, queryClient } = await openBoth();
    await chooseReserved(user);
    await choose(user, retainedForm(), '3201 — Laba Ditahan');
    const sent = changedByAnother();

    await reconnectAndSettle(queryClient);

    expect(within(retainedForm()).getByTitle(theirLabel)).toBeInTheDocument();
    leave(router, '/sales/customers');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    expectNoQuestion();
    leave(router, '/finance/account-mappings');
    await screen.findByRole('form', { name: text.codes.AR_TRADE.label });
    await chooseReserved(user);
    await saveRetained(user);
    await waitFor(() => {
      expect(sent).toEqual([{ account_id: reserved.id, version: 2 }]);
    });
  });

  it('pilihan yang dibuat selama menyimpan berangkat dari versi hasil simpan itu', async () => {
    const { user } = await openBoth();
    const held = deferred();
    const sent: unknown[] = [];
    server.use(
      http.get('/api/v1/account-mappings', ({ response }) =>
        response(200).json({ items: [{ ...current, account: reserved, version: 2 }, piutang] }),
      ),
      http.put('/api/v1/account-mappings/{code}', async ({ request, response }) => {
        sent.push(await request.json());
        await held.promise;
        return response(200).json({ ...current, account: reserved, version: 2 });
      }),
    );
    await chooseReserved(user);
    await saveRetained(user);
    await choose(user, retainedForm(), theirLabel);

    held.resolve();
    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    await saveRetained(user);

    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]).toEqual({ account_id: cadangan.id, version: 2 });
  });

  it('pilihan kembali ke Akun lama selama menyimpan tidak hilang', async () => {
    const { user } = await openBoth();
    const held = deferred();
    const saved = { ...current, account: reserved, version: 2 };
    server.use(
      http.get('/api/v1/account-mappings', ({ response }) =>
        response(200).json({ items: [saved, piutang] }),
      ),
      http.put('/api/v1/account-mappings/{code}', async ({ response }) => {
        await held.promise;
        return response(200).json(saved);
      }),
    );
    await chooseReserved(user);
    await saveRetained(user);
    await choose(user, retainedForm(), '3201 — Laba Ditahan');

    held.resolve();
    expect(await screen.findByText(text.saved)).toBeInTheDocument();

    expect(within(retainedForm()).getByTitle('3201 — Laba Ditahan')).toBeInTheDocument();
    expect(within(retainedForm()).getByRole('button', { name: saveButtons })).toBeEnabled();
  });

  it('Muat ulang yang lambat tidak menelan hasil simpan pemetaan lain', async () => {
    const { user } = await openBoth();
    await chooseReserved(user);
    await choose(user, piutangForm(), `${openingEquity.code} — ${openingEquity.name}`);
    changedByAnother();
    await saveRetained(user);
    await expectFocusedMessage(text.conflict);
    const held = deferred();
    server.use(
      http.get('/api/v1/account-mappings', async ({ response }) => {
        await held.promise;
        return response(200).json({ items: [theirs, piutang] });
      }),
      http.put('/api/v1/account-mappings/{code}', ({ response }) =>
        response.untyped(new Response(null, { status: 500 })),
      ),
    );

    await user.click(screen.getByRole('button', { name: messages.openLatest }));
    await user.click(within(piutangForm()).getByRole('button', { name: saveButtons }));
    held.resolve();

    expect(await screen.findByText(text.saveFailed)).toBeInTheDocument();
    await waitFor(() => {
      expect(within(retainedForm()).getByTitle(theirLabel)).toBeInTheDocument();
    });
  });

  it('sesudah tersimpan, data yang lebih baru tampil menggantikannya', async () => {
    const { user, router, queryClient } = await openBoth();
    let items = [current, piutang];
    server.use(
      http.get('/api/v1/account-mappings', ({ response }) => response(200).json({ items })),
      http.put('/api/v1/account-mappings/{code}', ({ response }) => {
        const saved = { ...current, account: reserved, version: 2 };
        items = [saved, piutang];
        return response(200).json(saved);
      }),
    );
    await chooseReserved(user);
    await saveRetained(user);
    expect(await screen.findByText(text.saved)).toBeInTheDocument();

    items = [{ ...theirs, version: 3 }, piutang];
    await reconnectAndSettle(queryClient);

    expect(within(retainedForm()).getByTitle(theirLabel)).toBeInTheDocument();
    leave(router, '/sales/customers');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    expectNoQuestion();
  });
});
