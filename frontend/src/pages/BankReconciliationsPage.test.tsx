import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { BankReconciliationSummary, CashAccountRef } from '../lib/api/client';
import { messages } from '../lib/messages';
import { typeDate } from '../test/date';
import { admin, bankReconciliationReader, signedInAs, warehouseStaff } from '../test/auth';
import { deferred } from '../test/deferred';
import { menuEntry, pagesWithoutData } from '../test/menu';
import { reconnectAndSettle } from '../test/reconnect';
import { renderApp } from '../test/renderApp';
import { resultAnnouncement } from '../test/resultCount';
import { expectRequired } from '../test/required';
import { http, server } from '../test/server';
import { answer, expectNoQuestion, leave, unsavedQuestion } from '../test/unsavedChanges';

const text = messages.bankReconciliations;

const kas: CashAccountRef = {
  id: '0190f1d2-0000-7000-8000-0000000b0001',
  code: 'KAS',
  name: 'Kas Kecil',
  kind: 'CASH',
  account: { id: '0190f1d2-0000-7000-8000-0000000a1101', code: '1101', name: 'Kas' },
};
const bca: CashAccountRef = {
  id: '0190f1d2-0000-7000-8000-0000000b0002',
  code: 'BCA',
  name: 'Bank BCA Operasional',
  kind: 'BANK',
  account: { id: '0190f1d2-0000-7000-8000-0000000a1102', code: '1102', name: 'Bank BCA' },
};

const march: BankReconciliationSummary = {
  id: '0190f1d2-0000-7000-8000-0000000d0001',
  cash_account: kas,
  statement_date: '2026-03-31',
  statement_balance: '1000000',
  status: 'COMPLETED',
  completed_by: { id: admin.id, email: admin.email, name: admin.name },
  completed_at: '2026-12-02T03:00:00Z',
  version: 3,
};
const april: BankReconciliationSummary = {
  id: '0190f1d2-0000-7000-8000-0000000d0002',
  cash_account: kas,
  statement_date: '2026-04-30',
  statement_balance: '-250.5',
  status: 'DRAFT',
  version: 1,
};

function serve(items: BankReconciliationSummary[]) {
  const queries: URLSearchParams[] = [];
  server.use(
    http.get('/api/v1/bank-reconciliations', ({ request, response }) => {
      queries.push(new URL(request.url).searchParams);
      return response(200).json({
        items,
        total: items.length,
        currency: { code: 'IDR', minor_unit: 2 },
      });
    }),
    http.get('/api/v1/bank-reconciliations/form-options', ({ response }) =>
      response(200).json({ cash_accounts: [bca, kas] }),
    ),
  );
  return queries;
}

async function openListAs(me = admin, items = [april, march]) {
  server.use(signedInAs(me));
  const queries = serve(items);
  const user = userEvent.setup();
  const { router, queryClient } = renderApp('/cash-bank/reconciliations');
  await screen.findByRole('heading', { name: text.title });
  return { user, queries, router, queryClient };
}

function row(date: string): HTMLElement {
  const tr = screen.getByText(date, { selector: 'td' }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${date}`);
  }
  return tr;
}

describe('Daftar Rekonsiliasi Bank', () => {
  it('menawarkan halaman terakhir dari halaman yang sudah kosong', async () => {
    server.use(signedInAs(admin));
    const queries = serve([]);
    server.use(
      http.get('/api/v1/bank-reconciliations', ({ request, response }) => {
        queries.push(new URL(request.url).searchParams);
        return response(200).json({
          items: [],
          total: 51,
          currency: { code: 'IDR', minor_unit: 2 },
        });
      }),
    );
    const user = userEvent.setup();
    renderApp('/cash-bank/reconciliations?page=9');

    expect(await screen.findByText(messages.documentList.emptyPage)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: messages.documentList.lastPage }));

    await waitFor(() => {
      expect(queries.at(-1)?.get('page')).toBe('2');
    });
  });

  it('menampilkan rekening, tanggal, saldo rekening koran, status, dan penyelesainya di grup Kas & Bank', async () => {
    await openListAs();

    expect(
      await menuEntry(messages.nav.cashAndBank, messages.nav.bankReconciliations),
    ).toBeInTheDocument();
    const done = within(row('31 Mar 2026'));
    // By its name, as a Rekening Kas/Bank is named elsewhere; the code is in the whole (#780).
    expect(done.getByText('Kas Kecil')).toBeInTheDocument();
    expect(done.queryByText('KAS')).not.toBeInTheDocument();
    expect(done.getByRole('cell', { name: '1.000.000,00' })).toBeInTheDocument();
    expect(done.getByText(text.status.COMPLETED)).toBeInTheDocument();
    expect(done.getByText(admin.name)).toBeInTheDocument();
    expect(
      done.getByRole('link', { name: text.openLabel('Kas Kecil', '31 Mar 2026') }),
    ).toHaveAttribute('href', `/cash-bank/reconciliations/${march.id}`);
    const draft = within(row('30 Apr 2026'));
    expect(draft.getByRole('cell', { name: '-250,50' })).toBeInTheDocument();
    expect(draft.getByText(text.status.DRAFT)).toBeInTheDocument();
  });

  it('tetap berjudul saat gagal dimuat, menawarkan Coba lagi, dan tidak mengaku kosong', async () => {
    server.use(signedInAs(admin));
    serve([april]);
    const user = userEvent.setup();
    server.use(
      http.get('/api/v1/bank-reconciliations', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
    );
    renderApp('/cash-bank/reconciliations');

    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: text.title })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: text.start })).toBeInTheDocument();
    expect(screen.queryByText(text.empty)).not.toBeInTheDocument();

    serve([april]);
    await user.click(screen.getByRole('button', { name: messages.retry }));

    expect(await screen.findByText(text.total(1))).toBeInTheDocument();
    expect(screen.queryByText(text.loadFailed)).not.toBeInTheDocument();
  });

  it('menyaring menurut rekening dengan cash_account_id', async () => {
    const { user, queries } = await openListAs();

    await user.click(screen.getByLabelText(text.cashAccountLabel));
    await user.click(await screen.findByText('KAS — Kas Kecil'));

    await waitFor(() => {
      expect(queries.at(-1)?.get('cash_account_id')).toBe(kas.id);
    });
  });

  it('mengumumkan jumlah hasil sesudah disaring, juga bila nol', async () => {
    const { user } = await openListAs();
    const region = resultAnnouncement();
    await waitFor(() => {
      expect(region).toHaveTextContent(text.total(2));
    });
    server.use(
      http.get('/api/v1/bank-reconciliations', ({ request, response }) => {
        const items =
          new URL(request.url).searchParams.get('cash_account_id') === kas.id ? [march] : [];
        return response(200).json({
          items,
          total: items.length,
          currency: { code: 'IDR', minor_unit: 2 },
        });
      }),
    );

    await user.click(screen.getByLabelText(text.cashAccountLabel));
    await user.click(await screen.findByText('KAS — Kas Kecil'));
    await waitFor(() => {
      expect(region).toHaveTextContent(text.total(1));
    });

    await user.click(screen.getByLabelText(text.cashAccountLabel));
    await user.click(await screen.findByText('BCA — Bank BCA Operasional'));
    await waitFor(() => {
      expect(region).toHaveTextContent(text.emptyFiltered);
    });
    expect(resultAnnouncement()).toBe(region);
  });

  it('tidak tampil bagi User tanpa bank_reconciliation.read, dan hanya membaca bagi pemegang .read saja', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/cash-bank/reconciliations');
    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.cashAndBank, messages.nav.bankReconciliations),
    ).not.toBeInTheDocument();
  });

  it('menyembunyikan Mulai Rekonsiliasi dari pemegang .read saja', async () => {
    await openListAs(bankReconciliationReader);

    expect(screen.queryByRole('button', { name: text.start })).not.toBeInTheDocument();
  });

  it('memulai Draf dengan rekening, tanggal, dan saldo rekening koran, lalu membuka halamannya', async () => {
    let sent: unknown;
    const { user } = await openListAs();
    await user.click(screen.getByRole('button', { name: text.start }));
    const dialog = await screen.findByRole('dialog', { name: text.startTitle });
    await user.click(within(dialog).getByLabelText(text.cashAccountLabel));
    await user.click(await screen.findByText('KAS — Kas Kecil'));
    await typeDate(user, within(dialog).getByLabelText(text.statementDateLabel), '30/4/2026');
    await user.type(within(dialog).getByLabelText(text.statementBalanceLabel), '-250,5');
    server.use(
      http.post('/api/v1/bank-reconciliations', async ({ request, response }) => {
        sent = await request.json();
        return response(201).json({
          ...april,
          cash_account: kas,
          status: 'DRAFT',
          book_balance: '0',
          receipts_in_transit: '0',
          payments_in_transit: '0',
          difference: '-250.5',
          lines: [],
          currency: { code: 'IDR', minor_unit: 2 },
          updated_at: '2026-12-01T03:00:00Z',
          updated_by: { id: admin.id, email: admin.email, name: admin.name },
        });
      }),
      http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json({
          ...april,
          book_balance: '0',
          receipts_in_transit: '0',
          payments_in_transit: '0',
          difference: '-250.5',
          lines: [],
          currency: { code: 'IDR', minor_unit: 2 },
          updated_at: '2026-12-01T03:00:00Z',
          updated_by: { id: admin.id, email: admin.email, name: admin.name },
        }),
      ),
    );
    await user.click(within(dialog).getByRole('button', { name: text.startSubmit }));

    await waitFor(() => {
      expect(sent).toEqual({
        cash_account_id: kas.id,
        statement_date: '2026-04-30',
        statement_balance: '-250.5',
      });
    });
    expect(
      await screen.findByRole('heading', { name: text.heading('KAS', 'Kas Kecil', '30 Apr 2026') }),
    ).toBeInTheDocument();
  });

  it('membuka dialog mulai dengan fokus di Rekening', async () => {
    const { user } = await openListAs();

    await user.click(screen.getByRole('button', { name: text.start }));
    const dialog = await screen.findByRole('dialog', { name: text.startTitle });

    await waitFor(() => {
      expect(within(dialog).getByRole('combobox', { name: text.cashAccountLabel })).toHaveFocus();
    });
  });

  it('memfokuskan rekening, isian teratas yang kosong, juga bila pilihannya dimuat belakangan', async () => {
    server.use(signedInAs(admin));
    serve([april]);
    let load = (): void => undefined;
    const loading = new Promise<void>((resolve) => {
      load = resolve;
    });
    server.use(
      http.get('/api/v1/bank-reconciliations/form-options', async ({ response }) => {
        await loading;
        return response(200).json({ cash_accounts: [bca, kas] });
      }),
    );
    const user = userEvent.setup();
    renderApp('/cash-bank/reconciliations');
    await user.click(await screen.findByRole('button', { name: text.start }));
    const dialog = await screen.findByRole('dialog', { name: text.startTitle });
    load();
    const account = await within(dialog).findByRole('combobox', { name: text.cashAccountLabel });

    await user.click(within(dialog).getByRole('button', { name: text.startSubmit }));

    await waitFor(() => {
      expect(account).toHaveFocus();
    });
  });

  it('memfokuskan rekening juga selama pilihannya belum dimuat', async () => {
    server.use(signedInAs(admin));
    serve([april]);
    server.use(
      http.get('/api/v1/bank-reconciliations/form-options', async ({ response }) => {
        await new Promise<never>(() => undefined);
        return response(200).json({ cash_accounts: [] });
      }),
    );
    const user = userEvent.setup();
    renderApp('/cash-bank/reconciliations');
    await user.click(await screen.findByRole('button', { name: text.start }));
    const dialog = await screen.findByRole('dialog', { name: text.startTitle });

    await user.click(within(dialog).getByRole('button', { name: text.startSubmit }));

    await waitFor(() => {
      expect(within(dialog).getByRole('combobox', { name: text.cashAccountLabel })).toHaveFocus();
    });
  });

  it('pilihan rekening yang gagal dimuat: isiannya tetap ada bersama Coba lagi, yang tidak membuang isian lain', async () => {
    server.use(signedInAs(admin), pagesWithoutData);
    serve([april]);
    let failing = true;
    let posted = 0;
    server.use(
      http.get('/api/v1/bank-reconciliations/form-options', ({ response }) =>
        failing
          ? response.untyped(new Response(null, { status: 500 }))
          : response(200).json({ cash_accounts: [bca, kas] }),
      ),
      http.post('/api/v1/bank-reconciliations', ({ response }) => {
        posted += 1;
        return response.untyped(new Response(null, { status: 500 }));
      }),
    );
    const user = userEvent.setup();
    renderApp('/cash-bank/reconciliations');
    await user.click(await screen.findByRole('button', { name: text.start }));
    const dialog = await screen.findByRole('dialog', { name: text.startTitle });
    expect(await within(dialog).findByText(text.optionsFailed)).toBeInTheDocument();
    const account = () => within(dialog).getByRole('combobox', { name: text.cashAccountLabel });
    await typeDate(user, within(dialog).getByLabelText(text.statementDateLabel), '30/4/2026');
    await user.type(within(dialog).getByLabelText(text.statementBalanceLabel), '-250,5');

    await user.click(within(dialog).getByRole('button', { name: text.startSubmit }));
    await waitFor(() => {
      expect(account()).toHaveFocus();
    });
    expect(within(dialog).getByText(text.cashAccountRequired)).toBeInTheDocument();
    expect(posted).toBe(0);

    failing = false;
    await user.click(within(dialog).getByRole('button', { name: messages.retry }));

    await waitFor(() => {
      expect(within(dialog).queryByText(text.optionsFailed)).not.toBeInTheDocument();
    });
    expect(account()).toHaveFocus();
    await user.click(account());
    expect(await screen.findByText('KAS — Kas Kecil')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(text.statementDateLabel)).toHaveValue('30 Apr 2026');
    expect(within(dialog).getByLabelText(text.statementBalanceLabel)).toHaveValue('-250,5');
  });

  it('rekening yang sudah dipilih tetap terlihat dan bisa dikirim bila pilihannya gagal dimuat ulang', async () => {
    const { user, dialog, queryClient } = await openStartDialog();
    await user.click(within(dialog).getByLabelText(text.cashAccountLabel));
    await user.click(await screen.findByText('KAS — Kas Kecil'));
    await typeDate(user, within(dialog).getByLabelText(text.statementDateLabel), '30/4/2026');
    await user.type(within(dialog).getByLabelText(text.statementBalanceLabel), '0');
    let sent: unknown;
    server.use(
      http.get('/api/v1/bank-reconciliations/form-options', ({ response }) =>
        response.untyped(new Response(null, { status: 500 })),
      ),
      http.post('/api/v1/bank-reconciliations', async ({ request, response }) => {
        sent = await request.json();
        return response.untyped(new Response(null, { status: 500 }));
      }),
    );

    await reconnectAndSettle(queryClient);

    expect(within(dialog).getByText(text.optionsFailed)).toBeInTheDocument();
    expect(within(dialog).getByTitle('KAS — Kas Kecil')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: text.startSubmit }));
    await waitFor(() => {
      expect(sent).toEqual(expect.objectContaining({ cash_account_id: kas.id }));
    });
  });

  it('menandai field yang ditolak server dan memeriksa isian sebelum mengirim', async () => {
    const { user } = await openListAs();
    server.use(
      http.post('/api/v1/bank-reconciliations', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [
            {
              field: 'statement_date',
              message: 'harus sesudah tanggal rekonsiliasi Selesai terakhir rekening ini',
            },
          ],
        }),
      ),
    );

    await user.click(screen.getByRole('button', { name: text.start }));
    const dialog = await screen.findByRole('dialog', { name: text.startTitle });
    await user.click(within(dialog).getByRole('button', { name: text.startSubmit }));
    expect(await within(dialog).findByText(text.cashAccountRequired)).toBeInTheDocument();
    expect(within(dialog).getByText(text.statementDateRequired)).toBeInTheDocument();
    expect(within(dialog).getByText(text.statementBalanceInvalid)).toBeInTheDocument();

    await user.click(within(dialog).getByLabelText(text.cashAccountLabel));
    await user.click(await screen.findByText('KAS — Kas Kecil'));
    await typeDate(user, within(dialog).getByLabelText(text.statementDateLabel), '31/3/2026');
    await user.type(within(dialog).getByLabelText(text.statementBalanceLabel), '0');
    await user.click(within(dialog).getByRole('button', { name: text.startSubmit }));

    expect(
      await within(dialog).findByText(
        'Harus sesudah tanggal rekonsiliasi Selesai terakhir rekening ini',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: text.startTitle })).toBeInTheDocument();
  });

  async function openStartDialog() {
    server.use(pagesWithoutData);
    const app = await openListAs();
    await app.user.click(screen.getByRole('button', { name: text.start }));
    const dialog = await screen.findByRole('dialog', { name: text.startTitle });
    await within(dialog).findByRole('combobox', { name: text.cashAccountLabel });
    return { ...app, dialog };
  }

  it('bertanya sebelum saldo yang diketik hilang, saat ditutup dan saat halaman ditinggalkan', async () => {
    const { user, router, dialog } = await openStartDialog();
    const balance = () => within(dialog).getByLabelText(text.statementBalanceLabel);
    await user.type(balance(), '12');

    await user.click(within(dialog).getByRole('button', { name: text.cancel }));
    await answer(user, 'stay');
    expect(balance()).toHaveValue('12');
    leave(router, '/sales/customers');
    await answer(user, 'stay');
    expect(balance()).toHaveValue('12');
    expect(window.location.pathname).toBe('/cash-bank/reconciliations');

    leave(router, '/sales/customers');
    await answer(user, 'discard');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
  });

  it('langsung menutup dialog mulai yang belum diisi', async () => {
    const { user, dialog } = await openStartDialog();
    expectRequired(dialog, [
      text.cashAccountLabel,
      text.statementDateLabel,
      text.statementBalanceLabel,
    ]);

    await user.click(within(dialog).getByRole('button', { name: text.cancel }));

    expectNoQuestion();
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
    });
  });

  /** Mulai pressed with everything filled in, sent to a server that has yet to answer. */
  async function startHeld() {
    const app = await openStartDialog();
    const { user, dialog } = app;
    const held = deferred();
    server.use(
      http.post('/api/v1/bank-reconciliations', async ({ response }) => {
        await held.promise;
        return response(201).json({
          ...april,
          cash_account: kas,
          status: 'DRAFT',
          book_balance: '0',
          receipts_in_transit: '0',
          payments_in_transit: '0',
          difference: '0',
          lines: [],
          currency: { code: 'IDR', minor_unit: 2 },
          updated_at: '2026-12-01T03:00:00Z',
          updated_by: { id: admin.id, email: admin.email, name: admin.name },
        });
      }),
    );
    await user.click(within(dialog).getByLabelText(text.cashAccountLabel));
    await user.click(await screen.findByText('KAS — Kas Kecil'));
    await typeDate(user, within(dialog).getByLabelText(text.statementDateLabel), '30/4/2026');
    await user.type(within(dialog).getByLabelText(text.statementBalanceLabel), '0');
    await user.click(within(dialog).getByRole('button', { name: text.startSubmit }));
    const finish = async () => {
      held.resolve();
      await waitFor(() => {
        expect(app.queryClient.isMutating()).toBe(0);
      });
    };
    return { ...app, finish };
  }

  it('mengikuti perpindahan yang ditahan, bukan membuka Draf, bila Draf lalu berhasil dimulai', async () => {
    const { router, finish } = await startHeld();
    leave(router, '/sales/customers');
    await unsavedQuestion();

    await finish();

    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    await waitFor(expectNoQuestion);
  });

  it('tidak membuka Draf dari dialog yang isiannya sudah dibuang', async () => {
    const { user, dialog, finish } = await startHeld();
    await user.click(within(dialog).getByRole('button', { name: text.cancel }));
    await answer(user, 'discard');

    await finish();

    expect(window.location.pathname).toBe('/cash-bank/reconciliations');
  });
});
