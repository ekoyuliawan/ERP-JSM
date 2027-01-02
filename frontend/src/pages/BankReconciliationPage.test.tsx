import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { BankReconciliation, BankReconciliationLine, Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { reconciliationShortcuts } from '../lib/shortcuts';
import { admin, bankReconciliationReader, signedInAs } from '../test/auth';
import { deferred } from '../test/deferred';
import { expectFocusedMessage } from '../test/focus';
import { pagesWithoutData } from '../test/menu';
import { reconnectAndSettle } from '../test/reconnect';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { answer, expectNoQuestion, leave, unsavedQuestion } from '../test/unsavedChanges';

const text = messages.bankReconciliations;

const kas = {
  id: '0190f1d2-0000-7000-8000-0000000b0001',
  code: 'KAS',
  name: 'Kas Kecil',
  kind: 'CASH',
  account: { id: '0190f1d2-0000-7000-8000-0000000a1101', code: '1101', name: 'Kas' },
} satisfies BankReconciliation['cash_account'];

function line(
  id: string,
  fields: Pick<BankReconciliationLine, 'entry_date' | 'source_number' | 'side' | 'amount'> &
    Partial<BankReconciliationLine>,
): BankReconciliationLine {
  return {
    id,
    source_type: 'MANUAL_JOURNAL',
    description: 'Jurnal',
    is_ticked: false,
    ...fields,
  };
}

const deposit = line('0190f1d2-0000-7000-8000-000000c00001', {
  entry_date: '2026-03-02',
  source_number: 'JV/2026/03/0001',
  description: 'Setoran Maret',
  side: 'DEBIT',
  amount: '2000000',
});
const rent = line('0190f1d2-0000-7000-8000-000000c00002', {
  entry_date: '2026-03-31',
  source_number: 'JV/2026/03/0002',
  description: 'Sewa Maret',
  side: 'CREDIT',
  amount: '1000000',
});
const cheque = line('0190f1d2-0000-7000-8000-000000c00003', {
  entry_date: '2026-03-31',
  source_number: 'JV/2026/03/0002',
  description: 'Sewa Maret',
  side: 'CREDIT',
  amount: '500000.5',
});

/** The Draf of 31 March: the bank shows 1.000.000 and nothing is ticked yet. */
const draft: BankReconciliation = {
  id: '0190f1d2-0000-7000-8000-0000000d0001',
  cash_account: kas,
  statement_date: '2026-03-31',
  statement_balance: '1000000',
  status: 'DRAFT',
  book_balance: '499999.5',
  receipts_in_transit: '2000000',
  payments_in_transit: '1500000.5',
  difference: '1000000',
  lines: [deposit, rent, cheque],
  currency: { code: 'IDR', minor_unit: 2 },
  version: 1,
  updated_at: '2026-12-01T03:00:00Z',
  updated_by: { id: admin.id, email: admin.email, name: admin.name },
};

/** The same Draf with what the bank shows ticked and saved: nothing differs. */
const balancedDraft: BankReconciliation = {
  ...draft,
  difference: '0',
  lines: [{ ...deposit, is_ticked: true }, { ...rent, is_ticked: true }, cheque],
};

/** Cash staff: they tick and save, and someone else completes. */
const bankStaff: Me = {
  ...bankReconciliationReader,
  permissions: ['bank_reconciliation.read', 'bank_reconciliation.create'],
};

const completed: BankReconciliation = {
  ...draft,
  status: 'COMPLETED',
  receipts_in_transit: '0',
  payments_in_transit: '500000.5',
  difference: '0',
  lines: [{ ...deposit, is_ticked: true }, { ...rent, is_ticked: true }, cheque],
  version: 3,
  completed_by: { id: admin.id, email: admin.email, name: admin.name },
  completed_at: '2026-12-02T03:00:00Z',
};

function summary(label: string): string {
  const value = screen.getByText(label, { selector: 'dt' }).nextElementSibling;
  return value?.textContent ?? '';
}

async function openReconciliationAs(me = admin, reconciliation = draft) {
  server.use(
    signedInAs(me),
    http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
      response(200).json(reconciliation),
    ),
  );
  const user = userEvent.setup();
  const { queryClient, router } = renderApp(`/cash-bank/reconciliations/${reconciliation.id}`);
  await screen.findByRole('heading', { name: text.heading('KAS', 'Kas Kecil', '31 Mar 2026') });
  return { user, queryClient, router };
}

function tickBox(number: string, amount: string): HTMLElement {
  return screen.getByRole('checkbox', { name: text.tickLine(number, amount) });
}

describe('Rekonsiliasi Bank', () => {
  it('dijawab Bantuan dengan pertanyaan tentang rekonsiliasinya', async () => {
    const { user } = await openReconciliationAs();

    await user.keyboard('?');

    const panel = screen.getByRole('complementary', { name: messages.help.title });
    for (const { question } of messages.help.reconciliation) {
      expect(within(panel).getByText(question)).toBeInTheDocument();
    }
  });

  it('menghitung ulang selisih setiap centang, dan Selesai nonaktif selama selisih bukan 0', async () => {
    const { user } = await openReconciliationAs();

    expect(summary(text.bookBalanceLabel)).toBe('499.999,50');
    expect(summary(text.receiptsInTransitLabel)).toBe('2.000.000,00');
    expect(summary(text.paymentsInTransitLabel)).toBe('1.500.000,50');
    expect(summary(text.statementPerBooksLabel)).toBe('0,00');
    expect(summary(text.differenceLabel)).toBe('1.000.000,00');
    expect(screen.getByRole('button', { name: text.complete })).toBeDisabled();

    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    expect(summary(text.receiptsInTransitLabel)).toBe('0,00');
    expect(summary(text.differenceLabel)).toBe('-1.000.000,00');
    expect(screen.getByRole('button', { name: text.complete })).toBeDisabled();

    await user.click(tickBox('JV/2026/03/0002', '1.000.000,00'));
    expect(summary(text.paymentsInTransitLabel)).toBe('500.000,50');
    expect(summary(text.statementPerBooksLabel)).toBe('1.000.000,00');
    expect(summary(text.differenceLabel)).toBe('0,00');
    expect(screen.getByRole('button', { name: text.complete })).toBeEnabled();

    // Unticked again, the deposit is in transit once more: the bank shows 2.000.000 more than it should.
    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    expect(summary(text.differenceLabel)).toBe('2.000.000,00');
    expect(screen.getByRole('button', { name: text.complete })).toBeDisabled();
  });

  it('memperbarui Selisih dan kedua saldo begitu centang atau saldo diubah', async () => {
    const { user } = await openReconciliationAs();
    const head = (label: string) => screen.getByRole('group', { name: label });

    expect(head(text.differenceLabel)).toHaveTextContent('1.000.000,00');
    expect(head(text.statementBalanceLabel)).toHaveTextContent('1.000.000,00');
    expect(head(text.bookBalanceLabel)).toHaveTextContent('499.999,50');

    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    expect(head(text.differenceLabel)).toHaveTextContent('-1.000.000,00');

    const balance = screen.getByRole('textbox', { name: text.statementBalanceLabel });
    await user.clear(balance);
    await user.type(balance, '2500000');
    expect(head(text.statementBalanceLabel)).toHaveTextContent('2.500.000,00');
    expect(head(text.differenceLabel)).toHaveTextContent('500.000,00');
  });

  it('menyimpan Selisih dan kedua saldo di bilah bawah, dengan Selesai menonjol hanya saat selisih 0', async () => {
    const { user } = await openReconciliationAs();
    const bar = within(screen.getByRole('group', { name: messages.documentForm.barLabel }));
    const complete = () => bar.getByRole('button', { name: text.complete });

    for (const label of [text.differenceLabel, text.statementBalanceLabel, text.bookBalanceLabel]) {
      expect(bar.getByRole('group', { name: label })).toBeInTheDocument();
    }
    expect(complete()).not.toHaveClass('ant-btn-primary');

    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    await user.click(tickBox('JV/2026/03/0002', '1.000.000,00'));
    expect(complete()).toHaveClass('ant-btn-primary');
  });

  it('menyebut di kaki apakah tersimpan dan siapa yang menyelesaikan, dan mengumumkannya sesudah Simpan', async () => {
    const { user } = await openReconciliationAs(bankStaff);
    const bar = within(screen.getByRole('group', { name: messages.documentForm.barLabel }));
    // On the page before its words, so that they are read out when they arrive.
    const announced = bar.getByRole('status');
    expect(announced).toHaveTextContent(text.differenceHelp);
    server.use(
      http.put('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json({ ...balancedDraft, version: 2 }),
      ),
    );

    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    await user.click(tickBox('JV/2026/03/0002', '1.000.000,00'));
    expect(bar.getByRole('alert')).toHaveTextContent(text.unsaved);
    expect(announced).toBeEmptyDOMElement();

    await user.click(screen.getByRole('button', { name: text.save }));

    await waitFor(() => {
      expect(announced).toHaveTextContent(text.savedAwaitingCompletion);
    });
    expect(bar.queryByText(text.unsaved)).not.toBeInTheDocument();
    expect(bar.queryByText(text.differenceHelp)).not.toBeInTheDocument();
  });

  it('mengatakan Rekonsiliasi berselisih 0 siap diselesaikan kepada yang boleh Selesai', async () => {
    const { user } = await openReconciliationAs(admin, balancedDraft);
    const bar = within(screen.getByRole('group', { name: messages.documentForm.barLabel }));

    expect(bar.getByRole('status')).toHaveTextContent(text.readyToComplete);

    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    expect(bar.getByRole('alert')).toHaveTextContent(text.unsaved);
    expect(bar.queryByText(text.readyToComplete)).not.toBeInTheDocument();
  });

  it('menghitung ulang selisih saat saldo rekening koran diubah', async () => {
    const { user } = await openReconciliationAs();

    const balance = screen.getByRole('textbox', { name: text.statementBalanceLabel });
    // Selesai cannot run without it, so its label is marked as one that has to be filled in.
    expect(balance).toBeRequired();
    expect(
      screen
        .getByText(text.statementBalanceLabel, { selector: 'label' })
        .querySelector('[data-required-mark]'),
    ).not.toBeNull();
    await user.clear(balance);
    await user.type(balance, '0');

    expect(summary(text.differenceLabel)).toBe('0,00');
    expect(screen.getByRole('button', { name: text.complete })).toBeEnabled();
  });

  it('menyimpan centang dengan versi yang dibaca, lalu menyelesaikan dengan versi hasil simpan', async () => {
    const saved: unknown[] = [];
    const completes: unknown[] = [];
    const { user } = await openReconciliationAs();
    server.use(
      http.put(
        '/api/v1/bank-reconciliations/{bankReconciliationId}',
        async ({ request, response }) => {
          saved.push(await request.json());
          return response(200).json({ ...draft, version: 2, difference: '0' });
        },
      ),
      http.post(
        '/api/v1/bank-reconciliations/{bankReconciliationId}/complete',
        async ({ request, response }) => {
          completes.push(await request.json());
          return response(200).json(completed);
        },
      ),
    );

    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    await user.click(tickBox('JV/2026/03/0002', '1.000.000,00'));
    await user.click(screen.getByRole('button', { name: text.complete }));

    await waitFor(() => {
      expect(completes).toEqual([{ version: 2 }]);
    });
    expect(saved).toEqual([
      {
        statement_date: '2026-03-31',
        statement_balance: '1000000',
        ticked_line_ids: [deposit.id, rent.id],
        version: 1,
      },
    ]);
    expect(await screen.findByText(text.status.COMPLETED)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.complete })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: text.reopen })).toBeInTheDocument();
  });

  it('menyimpan Draf tanpa menyelesaikannya', async () => {
    const saved: unknown[] = [];
    const { user } = await openReconciliationAs();
    server.use(
      http.put(
        '/api/v1/bank-reconciliations/{bankReconciliationId}',
        async ({ request, response }) => {
          saved.push(await request.json());
          return response(200).json({
            ...draft,
            version: 2,
            lines: [{ ...deposit, is_ticked: true }, rent, cheque],
          });
        },
      ),
    );

    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    await user.click(screen.getByRole('button', { name: text.save }));

    await waitFor(() => {
      expect(saved).toHaveLength(1);
    });
    expect(await screen.findByRole('button', { name: text.save })).toBeDisabled();
  });

  it('tidak mengulang nomor dokumen di Keterangannya', async () => {
    const lines = [
      line('0190f1d2-0000-7000-8000-000000c00900', {
        entry_date: '2026-03-02',
        source_number: 'PV/BCA/2026/03/0001',
        side: 'CREDIT',
        amount: '1000',
      }),
    ].map((each) => ({
      ...each,
      description: 'Pembayaran Vendor PV/BCA/2026/03/0001 kepada PT Gudang Aman',
    }));
    await openReconciliationAs(admin, { ...draft, lines });

    expect(screen.getByText('Pembayaran Vendor kepada PT Gudang Aman')).toBeInTheDocument();
  });

  // Ticking against a bank statement needs every line, however many: nothing is held back.
  it('menampilkan semua baris untuk dicentang, juga lebih dari 12', async () => {
    const lines = Array.from({ length: 13 }, (_, index) =>
      line(`0190f1d2-0000-7000-8000-000000c001${String(index).padStart(2, '0')}`, {
        entry_date: '2026-03-02',
        source_number: `JV/2026/03/${String(index + 100)}`,
        side: 'DEBIT',
        amount: '1000',
      }),
    );
    await openReconciliationAs(admin, { ...draft, lines });

    expect(screen.getByRole('row', { name: /JV\/2026\/03\/112/ })).toBeInTheDocument();
  });

  const lineTab = (name: string) =>
    within(screen.getByRole('radiogroup', { name: text.viewsLabel })).getByRole('radio', {
      name: new RegExp(`^${name} `),
    });
  // The radio itself is not under the pointer: its label, the tab, is.
  const tabLabel = (name: string) => screen.getByText(name, { selector: 'label span' });
  const tabText = (name: string) => lineTab(name).closest('label')?.textContent;
  // The boxes of the rows, under the one in the column's head.
  const shownTicks = () =>
    within(screen.getByRole('table', { name: text.linesTitle }))
      .queryAllByRole('checkbox')
      .filter((box) => box.closest('tbody') !== null)
      .map((box) => box.getAttribute('aria-label'));
  const bar = () => screen.getByRole('group', { name: messages.documentForm.barLabel });
  const searchBox = () => screen.getByRole('searchbox', { name: text.searchLabel });
  const announced = () => document.querySelector('[data-result-count]');

  const depositTick = text.tickLine('JV/2026/03/0001', '2.000.000,00');
  const rentTick = text.tickLine('JV/2026/03/0002', '1.000.000,00');
  const chequeTick = text.tickLine('JV/2026/03/0002', '500.000,50');

  it('menyaring baris menurut Cocok dan Belum cocok, dengan jumlahnya di tab dan di kaki', async () => {
    const { user } = await openReconciliationAs(admin, {
      ...draft,
      lines: [{ ...deposit, is_ticked: true }, rent, cheque],
    });

    expect(shownTicks()).toEqual([depositTick, rentTick, chequeTick]);
    expect(tabText(text.views.all)).toBe(`${text.views.all} 3`);
    expect(tabText(text.views.unmatched)).toBe(`${text.views.unmatched} 2`);
    expect(tabText(text.views.matched)).toBe(`${text.views.matched} 1`);
    expect(bar()).toHaveTextContent(text.matched(1, 3));

    await user.click(tabLabel(text.views.unmatched));
    expect(shownTicks()).toEqual([rentTick, chequeTick]);

    await user.click(tabLabel(text.views.matched));
    expect(shownTicks()).toEqual([depositTick]);
  });

  it('tidak memindahkan baris yang baru dicentang sampai tabnya dipilih lagi', async () => {
    const { user } = await openReconciliationAs();
    await user.click(tabLabel(text.views.unmatched));

    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));

    expect(shownTicks()).toEqual([depositTick, rentTick, chequeTick]);
    expect(tabText(text.views.unmatched)).toBe(`${text.views.unmatched} 2`);
    expect(tabText(text.views.matched)).toBe(`${text.views.matched} 1`);
    expect(bar()).toHaveTextContent(text.matched(1, 3));

    await user.click(tabLabel(text.views.all));
    await user.click(tabLabel(text.views.unmatched));
    expect(shownTicks()).toEqual([rentTick, chequeTick]);
  });

  it('mengatakan kenapa tab kosong', async () => {
    const { user } = await openReconciliationAs();

    await user.click(tabLabel(text.views.matched));
    // Said on screen and to a screen reader, in the same words.
    expect(screen.getByText(text.noneMatched)).toBeInTheDocument();
    expect(announced()).toHaveTextContent(text.noneMatched);

    await user.click(tabLabel(text.views.all));
    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    await user.click(tickBox('JV/2026/03/0002', '1.000.000,00'));
    await user.click(tickBox('JV/2026/03/0002', '500.000,50'));
    await user.click(tabLabel(text.views.unmatched));
    expect(screen.getByText(text.allMatched)).toBeInTheDocument();
    expect(announced()).toHaveTextContent(text.allMatched);
  });

  it.each([
    { typed: '0001', found: [depositTick] },
    { typed: 'setoran', found: [depositTick] },
    { typed: 'cek 991', found: [chequeTick] },
    { typed: '1.000.000', found: [rentTick] },
    { typed: '500000,50', found: [chequeTick] },
  ])('mencari baris menurut nomor, keterangan, memo, atau jumlah: $typed', async (search) => {
    const { user } = await openReconciliationAs(admin, {
      ...draft,
      lines: [deposit, rent, { ...cheque, memo: 'Cek 991' }],
    });

    await user.type(searchBox(), search.typed);

    await waitFor(() => {
      expect(shownTicks()).toEqual(search.found);
    });
  });

  it('menyimpan juga centang yang tersembunyi oleh pencarian, dan Selisih tetap dari semua baris', async () => {
    const saved: unknown[] = [];
    const { user } = await openReconciliationAs();
    server.use(
      http.put(
        '/api/v1/bank-reconciliations/{bankReconciliationId}',
        async ({ request, response }) => {
          saved.push(await request.json());
          return response(200).json({
            ...draft,
            lines: [{ ...deposit, is_ticked: true }, rent, cheque],
            version: 2,
          });
        },
      ),
    );
    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));

    await user.type(searchBox(), 'sewa');
    await waitFor(() => {
      expect(shownTicks()).toEqual([rentTick, chequeTick]);
    });
    expect(summary(text.differenceLabel)).toBe('-1.000.000,00');
    await user.click(screen.getByRole('button', { name: text.save }));

    await waitFor(() => {
      expect(saved).toEqual([expect.objectContaining({ ticked_line_ids: [deposit.id] })]);
    });
  });

  it('menawarkan mencari di semua baris bila tab yang dipilih menyembunyikan hasilnya', async () => {
    const { user } = await openReconciliationAs();
    await user.click(tabLabel(text.views.matched));

    await user.type(searchBox(), 'setoran');
    const widen = await screen.findByRole('button', { name: text.searchAll });
    const sentence = text.noMatchInTab('setoran', text.views.matched);
    expect(screen.getByText(sentence)).toBeInTheDocument();
    expect(announced()).toHaveTextContent(sentence);
    expect(screen.getByText(messages.documentList.noMatchHint)).toBeInTheDocument();
    await user.click(widen);

    expect(lineTab(text.views.all)).toBeChecked();
    expect(shownTicks()).toEqual([depositTick]);
    // The button left with the focus, which goes on to the search.
    expect(searchBox()).toHaveFocus();
  });

  it('menghapus pencarian yang tidak menemukan apa pun, dengan fokus kembali ke kotaknya', async () => {
    const { user } = await openReconciliationAs();

    await user.type(searchBox(), 'tidak ada');
    await user.click(
      await screen.findByRole('button', { name: messages.documentList.clearSearch }),
    );

    expect(searchBox()).toHaveValue('');
    expect(searchBox()).toHaveFocus();
    expect(shownTicks()).toEqual([depositTick, rentTick, chequeTick]);
  });

  it('mengumumkan lagi jumlah yang sama bila tabnya lain', async () => {
    const { user } = await openReconciliationAs();
    expect(announced()).toHaveTextContent(text.found(3, text.views.all, ''));

    await user.click(tabLabel(text.views.unmatched));

    expect(announced()).toHaveTextContent(text.found(3, text.views.unmatched, ''));
  });

  it('pindah dari kotak cari ke centang baris pertama dengan panah bawah', async () => {
    const { user } = await openReconciliationAs();
    await user.type(searchBox(), 'sewa');
    await waitFor(() => {
      expect(shownTicks()).toEqual([rentTick, chequeTick]);
    });

    await user.keyboard('{ArrowDown}');

    expect(tickBox('JV/2026/03/0002', '1.000.000,00')).toHaveFocus();
  });

  it('menyebut jumlah cocok, tab, dan kata yang dicari pada cetakan Ctrl P', async () => {
    const { user } = await openReconciliationAs();
    await user.click(tabLabel(text.views.unmatched));
    await user.type(searchBox(), 'sewa{Enter}');

    expect(
      screen.getByText(
        [
          text.matched(0, 3),
          messages.documentList.filterValue(text.viewsLabel, text.views.unmatched),
          messages.documentList.filterValue(text.searchLabel, 'sewa'),
        ].join(' · '),
      ),
    ).toBeInTheDocument();
  });

  it('menampilkan rekonsiliasi Selesai tanpa centang yang dapat diubah, dengan Buka kembali dan penyelesainya', async () => {
    const reopens: unknown[] = [];
    const { user } = await openReconciliationAs(admin, completed);
    server.use(
      http.post(
        '/api/v1/bank-reconciliations/{bankReconciliationId}/reopen',
        async ({ request, response }) => {
          reopens.push(await request.json());
          return response(200).json({ ...draft, version: 4 });
        },
      ),
    );

    expect(screen.getByText(text.status.COMPLETED)).toBeInTheDocument();
    expect(within(screen.getByRole('alert')).getByText(new RegExp(admin.name))).toBeInTheDocument();
    expect(tickBox('JV/2026/03/0001', '2.000.000,00')).toBeDisabled();
    expect(tickBox('JV/2026/03/0001', '2.000.000,00')).toBeChecked();
    expect(screen.queryByRole('button', { name: text.save })).not.toBeInTheDocument();
    expect(summary(text.differenceLabel)).toBe('0,00');

    await user.click(screen.getByRole('button', { name: text.reopen }));

    await waitFor(() => {
      expect(reopens).toEqual([{ version: 3 }]);
    });
    expect(await screen.findByText(text.status.DRAFT)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: text.complete })).toBeInTheDocument();
  });

  it('memindahkan fokus ke pesan berhasil sesudah Selesai', async () => {
    const { user } = await openReconciliationAs();
    server.use(
      http.put('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json({ ...draft, version: 2, difference: '0' }),
      ),
      http.post('/api/v1/bank-reconciliations/{bankReconciliationId}/complete', ({ response }) =>
        response(200).json(completed),
      ),
    );

    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    await user.click(tickBox('JV/2026/03/0002', '1.000.000,00'));
    await user.click(screen.getByRole('button', { name: text.complete }));

    await expectFocusedMessage(text.completed);
  });

  it('memindahkan fokus ke pesan berhasil sesudah Buka kembali, dengan centang dari server', async () => {
    const { user } = await openReconciliationAs(admin, completed);
    server.use(
      http.post('/api/v1/bank-reconciliations/{bankReconciliationId}/reopen', ({ response }) =>
        response(200).json({ ...draft, version: 4 }),
      ),
    );
    expect(tickBox('JV/2026/03/0001', '2.000.000,00')).toBeChecked();

    await user.click(screen.getByRole('button', { name: text.reopen }));

    await expectFocusedMessage(text.reopened);
    expect(tickBox('JV/2026/03/0001', '2.000.000,00')).not.toBeChecked();
    // What the User does next is not reported any more once another action starts.
    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    server.use(
      http.put('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json({
          ...draft,
          version: 5,
          lines: [{ ...deposit, is_ticked: true }, rent, cheque],
        }),
      ),
    );
    await user.click(screen.getByRole('button', { name: text.save }));
    // Saved: nothing is left unsaved, and Buka kembali is not said again.
    await waitFor(() => {
      expect(screen.queryByText(text.unsaved)).not.toBeInTheDocument();
    });
    expect(screen.queryByText(text.reopened)).not.toBeInTheDocument();
  });

  it('tidak memindahkan fokus saat rekonsiliasi yang sudah Selesai dibuka', async () => {
    await openReconciliationAs(admin, completed);

    expect(screen.getByText(new RegExp(admin.name), { selector: 'div' })).toBeInTheDocument();
    expect(screen.queryByText(text.completed)).not.toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });

  it('tetap menyebut konflik saat muat ulang menunjukkan rekonsiliasinya sudah Selesai', async () => {
    const { user } = await openReconciliationAs();
    server.use(
      http.put('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        }),
      ),
      // Someone else completed it: that is what the reload after the failure shows.
      http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json(completed),
      ),
    );

    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    await user.click(screen.getByRole('button', { name: text.save }));

    expect(await screen.findByRole('button', { name: text.reopen })).toBeInTheDocument();
    await expectFocusedMessage(text.conflict);
  });

  it('tidak lagi menyebut gagal lain saat muat ulang menunjukkan rekonsiliasinya sudah Selesai', async () => {
    const { user } = await openReconciliationAs();
    server.use(
      // The save went through but its answer was lost.
      http.put('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
      http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json(completed),
      ),
    );

    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    await user.click(screen.getByRole('button', { name: text.save }));

    expect(await screen.findByRole('button', { name: text.reopen })).toBeInTheDocument();
    expect(screen.queryByText(text.saveFailed)).not.toBeInTheDocument();
  });

  it('tidak mengulang pesan berhasil saat status kembali sama karena perubahan orang lain', async () => {
    const { user, queryClient } = await openReconciliationAs(admin, completed);
    server.use(
      http.post('/api/v1/bank-reconciliations/{bankReconciliationId}/reopen', ({ response }) =>
        response(200).json({ ...draft, version: 4 }),
      ),
    );
    await user.click(screen.getByRole('button', { name: text.reopen }));
    await expectFocusedMessage(text.reopened);

    // Others complete it, then reopen it: the same status, but not what this User made.
    for (const other of [
      { ...completed, version: 5 },
      { ...draft, version: 6 },
    ]) {
      server.use(
        http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
          response(200).json(other),
        ),
      );
      await reconnectAndSettle(queryClient);
    }

    expect(screen.getByRole('button', { name: text.complete })).toBeInTheDocument();
    expect(screen.queryByText(text.reopened)).not.toBeInTheDocument();
  });

  it('tidak membawa pesan berhasil ke rekonsiliasi lain', async () => {
    const { user, router } = await openReconciliationAs(admin, completed);
    server.use(
      http.post('/api/v1/bank-reconciliations/{bankReconciliationId}/reopen', ({ response }) =>
        response(200).json({ ...draft, version: 4 }),
      ),
    );
    await user.click(screen.getByRole('button', { name: text.reopen }));
    await expectFocusedMessage(text.reopened);

    const next = {
      ...draft,
      id: '0190f1d2-0000-7000-8000-0000000d0002',
      statement_date: '2026-04-30',
      version: 4,
    };
    server.use(
      http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json(next),
      ),
    );
    await act(() =>
      router.navigate({
        to: '/cash-bank/reconciliations/$bankReconciliationId',
        params: { bankReconciliationId: next.id },
      }),
    );

    await screen.findByRole('heading', { name: text.heading('KAS', 'Kas Kecil', '30 Apr 2026') });
    expect(screen.queryByText(text.reopened)).not.toBeInTheDocument();
  });

  it('hanya menampilkan aksi yang Permission-nya dipegang, dan hanya membaca bagi pemegang .read saja', async () => {
    await openReconciliationAs(bankReconciliationReader);

    expect(tickBox('JV/2026/03/0001', '2.000.000,00')).toBeDisabled();
    expect(screen.queryByRole('button', { name: text.complete })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.save })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.reopen })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: messages.reports.print })).toBeInTheDocument();
  });

  it('menampilkan penolakan selisih dari server sebagai penolakan, dan konflik versi sebagai konflik', async () => {
    const { user } = await openReconciliationAs();
    server.use(
      http.put('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json({ ...draft, version: 2 }),
      ),
      http.post('/api/v1/bank-reconciliations/{bankReconciliationId}/complete', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'difference', message: 'harus 0 sebelum rekonsiliasi diselesaikan' }],
        }),
      ),
    );
    const balance = screen.getByRole('textbox', { name: text.statementBalanceLabel });
    await user.clear(balance);
    await user.type(balance, '0');

    await user.click(screen.getByRole('button', { name: text.complete }));

    expect(
      await screen.findByText('Harus 0 sebelum rekonsiliasi diselesaikan'),
    ).toBeInTheDocument();

    server.use(
      http.put('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        }),
      ),
    );
    await user.click(screen.getByRole('button', { name: text.save }));

    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
  });

  const refused = {
    type: 'about:blank',
    title: 'Internal',
    status: 500,
    code: 'INTERNAL_ERROR',
  };

  it.each([
    // Its lines ticked: nothing is left to save, so Selesai sends only itself.
    {
      action: 'complete',
      reconciliation: { ...draft, lines: completed.lines },
      button: text.complete,
    },
    { action: 'reopen', reconciliation: completed, button: text.reopen },
  ] as const)(
    'memindahkan fokus ke pesan gagal sesudah $action ditolak, juga saat ditolak lagi, kecuali User sudah pindah',
    async ({ action, reconciliation, button }) => {
      let answered = Promise.resolve();
      const { user } = await openReconciliationAs(admin, reconciliation);
      server.use(
        http.post(
          `/api/v1/bank-reconciliations/{bankReconciliationId}/${action}`,
          async ({ response }) => {
            await answered;
            return response.untyped(HttpResponse.json(refused, { status: 500 }));
          },
        ),
      );
      const press = async () => {
        screen.getByRole('button', { name: (name) => name.endsWith(button) }).focus();
        await user.keyboard('{Enter}');
      };

      for (let attempt = 0; attempt < 2; attempt++) {
        await press();
        await expectFocusedMessage(text.saveFailed);
      }

      const held = deferred();
      answered = held.promise;
      await press();
      await waitFor(() => {
        expect(screen.queryByText(text.saveFailed)).not.toBeInTheDocument();
      });
      const elsewhere = screen.getByRole('link', { name: messages.reports.print });
      elsewhere.focus();
      held.resolve();

      expect(await screen.findByText(text.saveFailed)).toBeInTheDocument();
      expect(elsewhere).toHaveFocus();
    },
  );

  it('menampilkan Rekonsiliasi yang tidak ditemukan sebagai tidak ditemukan', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(404).json({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          code: 'NOT_FOUND',
        }),
      ),
    );
    renderApp(`/cash-bank/reconciliations/${draft.id}`);

    expect(await screen.findByText(text.notFound)).toBeInTheDocument();
    expect(within(document.body).queryByRole('checkbox')).not.toBeInTheDocument();
    // Loading again cannot bring it back: the way on is the list.
    expect(screen.getByRole('heading', { level: 1, name: text.title })).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: messages.sourceDocument('').backToList }),
    ).toHaveAttribute('href', '/cash-bank/reconciliations');
    expect(screen.queryByRole('button', { name: messages.retry })).not.toBeInTheDocument();
  });

  it('tetap berjudul saat gagal dimuat, dan Coba lagi menampilkan rekonsiliasinya', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/cash-bank/reconciliations/${draft.id}`);

    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: text.title })).toBeInTheDocument();

    server.use(
      http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json(draft),
      ),
    );
    await user.click(screen.getByRole('button', { name: messages.retry }));

    expect(
      await screen.findByRole('heading', {
        name: text.heading('KAS', 'Kas Kecil', '31 Mar 2026'),
      }),
    ).toBeInTheDocument();
  });

  it('mempertahankan centang saat simpan gagal lalu muat ulangnya juga gagal', async () => {
    const { user } = await openReconciliationAs();
    server.use(
      http.put('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
      http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
    );

    await user.click(tickBox('JV/2026/03/0001', '2.000.000,00'));
    await user.click(screen.getByRole('button', { name: text.save }));

    expect(await screen.findByText(text.saveFailed)).toBeInTheDocument();
    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(tickBox('JV/2026/03/0001', '2.000.000,00')).toBeChecked();
    expect(screen.getByRole('button', { name: messages.retry })).toBeInTheDocument();
  });
});

describe('Rekonsiliasi Bank yang belum disimpan', () => {
  async function open(reconciliation = draft) {
    server.use(pagesWithoutData);
    return openReconciliationAs(admin, reconciliation);
  }

  const balance = () => screen.getByLabelText(text.statementBalanceLabel, { selector: 'input' });
  const depositBox = () => tickBox('JV/2026/03/0001', '2.000.000,00');

  async function expectLeftWithoutQuestion() {
    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    expectNoQuestion();
  }

  it('bertanya sebelum centang hilang karena pindah halaman', async () => {
    const { user, router } = await open();
    await user.click(depositBox());

    leave(router, '/sales/customers');
    await answer(user, 'stay');
    expect(depositBox()).toBeChecked();

    leave(router, '/sales/customers');
    await answer(user, 'discard');
    await expectLeftWithoutQuestion();
  });

  it.each([
    { typed: '5,00', kind: 'berbeda' },
    { typed: 'lima juta', kind: 'tidak terbaca sebagai angka' },
  ])('bertanya sebelum saldo rekening koran yang $kind hilang', async ({ typed }) => {
    const { user, router } = await open();
    await user.clear(balance());
    await user.type(balance(), typed);

    leave(router, '/sales/customers');

    await answer(user, 'stay');
    expect(balance()).toHaveValue(typed);
  });

  it('tidak bertanya selama centang dan saldo kembali seperti tersimpan', async () => {
    const { user, router } = await open();
    await user.click(depositBox());
    await user.click(depositBox());
    await user.clear(balance());
    await user.type(balance(), '1000000');
    await user.tab();

    leave(router, '/sales/customers');

    await expectLeftWithoutQuestion();
  });

  const savedDraft = {
    ...draft,
    version: 2,
    lines: [{ ...deposit, is_ticked: true }, rent, cheque],
  };

  it('meneruskan perpindahan yang ditahan bila simpanannya lalu berhasil', async () => {
    const held = deferred();
    const { user, router } = await open();
    server.use(
      http.put('/api/v1/bank-reconciliations/{bankReconciliationId}', async ({ response }) => {
        await held.promise;
        return response(200).json(savedDraft);
      }),
    );
    await user.click(depositBox());
    await user.click(screen.getByRole('button', { name: text.save }));
    leave(router, '/sales/customers');
    await unsavedQuestion();

    held.resolve();

    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    await waitFor(expectNoQuestion);
  });

  it('tidak bertanya sesudah Selesai berhasil', async () => {
    const { user, router } = await open();
    server.use(
      http.put('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json({ ...draft, version: 2, difference: '0' }),
      ),
      http.post('/api/v1/bank-reconciliations/{bankReconciliationId}/complete', ({ response }) =>
        response(200).json(completed),
      ),
    );
    await user.click(depositBox());
    await user.click(tickBox('JV/2026/03/0002', '1.000.000,00'));
    await user.click(screen.getByRole('button', { name: text.complete }));
    await expectFocusedMessage(text.completed);

    leave(router, '/sales/customers');

    await expectLeftWithoutQuestion();
  });

  it('tidak bertanya sesudah Buka kembali berhasil', async () => {
    const { user, router } = await open(completed);
    server.use(
      http.post('/api/v1/bank-reconciliations/{bankReconciliationId}/reopen', ({ response }) =>
        response(200).json({ ...draft, version: 4 }),
      ),
    );
    await user.click(screen.getByRole('button', { name: text.reopen }));
    await expectFocusedMessage(text.reopened);

    leave(router, '/sales/customers');

    await expectLeftWithoutQuestion();
  });

  it('tidak bertanya bila centang tersimpan berubah di server tanpa disentuh di sini', async () => {
    const { router, queryClient } = await open();
    server.use(
      http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json(savedDraft),
      ),
    );
    await reconnectAndSettle(queryClient);
    expect(depositBox()).toBeChecked();

    leave(router, '/sales/customers');

    await expectLeftWithoutQuestion();
  });
});

describe('Rekonsiliasi Bank: banyak baris sekaligus', () => {
  /** Five Penerimaan of 1.000 each, none ticked. */
  const five: BankReconciliation = {
    ...draft,
    lines: [1, 2, 3, 4, 5].map((n) =>
      line(`0190f1d2-0000-7000-8000-000000c002${String(n).padStart(2, '0')}`, {
        entry_date: '2026-03-02',
        source_number: `JV/2026/03/010${String(n)}`,
        description: n % 2 === 0 ? 'Bunga' : 'Setoran',
        side: 'DEBIT',
        amount: '1000',
      }),
    ),
  };
  const box = (n: number) => tickBox(`JV/2026/03/010${String(n)}`, '1.000,00');
  const ticks = () => [1, 2, 3, 4, 5].filter((n) => box(n).matches(':checked'));
  const head = (count: number) => screen.getByRole('checkbox', { name: text.tickShown(count) });
  const tab = (name: string) => screen.getByText(name, { selector: 'label span' });
  // Searched on Enter at once, not after the pause that follows typing.
  const searchFor = async (user: ReturnType<typeof userEvent.setup>, word: string) => {
    const search = screen.getByRole('searchbox', { name: text.searchLabel });
    await user.clear(search);
    await user.type(search, `${word}{Enter}`);
  };
  const shiftClick = async (user: ReturnType<typeof userEvent.setup>, element: HTMLElement) => {
    await user.keyboard('{Shift>}');
    await user.click(element);
    await user.keyboard('{/Shift}');
  };

  it('mencocokkan yang tampil saja dari kotak kepala, menurut tab dan kata cari', async () => {
    const { user } = await openReconciliationAs();
    await user.click(tab(text.views.unmatched));
    await searchFor(user, 'Sewa');

    await user.click(head(2));

    // Still shown, as a line ticked by hand is, until a tab is chosen again.
    expect(tickBox('JV/2026/03/0002', '1.000.000,00')).toBeChecked();
    expect(tickBox('JV/2026/03/0002', '500.000,50')).toBeChecked();
    expect(head(2)).toBeChecked();
    // Only the Setoran of 2.000.000 is left in transit.
    expect(summary(text.differenceLabel)).toBe('2.500.000,50');
    await searchFor(user, '');
    await user.click(tab(text.views.all));
    expect(tickBox('JV/2026/03/0001', '2.000.000,00')).not.toBeChecked();
    expect(screen.getByRole('button', { name: text.save })).toBeEnabled();
  });

  it('setengah tercentang bila sebagian sudah cocok, mencentang semua, lalu melepas semua', async () => {
    const { user } = await openReconciliationAs(admin, five);
    expect(head(5)).not.toBeChecked();
    expect(head(5)).not.toBePartiallyChecked();

    await user.click(box(2));
    expect(head(5)).toBePartiallyChecked();

    await user.click(head(5));
    expect(ticks()).toEqual([1, 2, 3, 4, 5]);
    expect(head(5)).toBeChecked();

    await user.click(head(5));
    expect(ticks()).toEqual([]);
    expect(head(5)).not.toBeChecked();
  });

  it('mencentang rentang dengan Shift, mengikuti keadaan baru baris yang diklik', async () => {
    const { user } = await openReconciliationAs(admin, five);
    // No click before it, so only the line itself.
    await shiftClick(user, box(2));
    expect(ticks()).toEqual([2]);

    await shiftClick(user, box(4));
    expect(ticks()).toEqual([2, 3, 4]);

    // From the line last clicked, 4, to 3: unticked as 3 became.
    await shiftClick(user, box(3));
    expect(ticks()).toEqual([2]);
  });

  it('menghitung rentang menurut baris yang tampil, dan hanya baris itu bila awalnya tidak tampil', async () => {
    const { user } = await openReconciliationAs(admin, five);
    await user.click(box(1));
    await searchFor(user, 'Setoran');

    await shiftClick(user, box(5));
    await searchFor(user, '');
    // 2 and 4 were not shown, so they are left as they were.
    expect(ticks()).toEqual([1, 3, 5]);

    await searchFor(user, 'Bunga');
    await shiftClick(user, box(4));
    await searchFor(user, '');
    expect(ticks()).toEqual([1, 3, 4, 5]);
  });

  it('berpindah baris dengan panah, mencentang dengan Spasi, dan satu perhentian Tab', async () => {
    const { user } = await openReconciliationAs(admin, five);

    // ↓ on a page just opened goes to the first line.
    await user.keyboard('{ArrowDown}');
    expect(box(1)).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(box(3)).toHaveFocus();
    await user.keyboard(' ');
    expect(ticks()).toEqual([3]);
    await user.keyboard('{ArrowUp}');
    expect(box(2)).toHaveFocus();
    await user.keyboard('{End}');
    expect(box(5)).toHaveFocus();
    await user.keyboard('{Home}');
    expect(box(1)).toHaveFocus();

    await user.tab();
    expect(screen.getByRole('table', { name: text.linesTitle })).not.toContainElement(
      document.activeElement instanceof HTMLElement ? document.activeElement : null,
    );
  });

  it('menyebut kuncinya di kaki tabel dan di Bantuan', async () => {
    const { user } = await openReconciliationAs(admin, five);

    for (const { does } of reconciliationShortcuts.hints) {
      expect(screen.getByText(does)).toBeInTheDocument();
    }
    await user.keyboard('?');
    const panel = screen.getByRole('complementary', { name: messages.help.title });
    expect(within(panel).getByText(reconciliationShortcuts.list.title)).toBeInTheDocument();
  });

  it.each([
    ['tanpa izin mengubah', bankReconciliationReader, draft],
    ['sesudah Selesai', admin, completed],
  ])('mematikan kotak kepala %s, tanpa petunjuk kunci', async (_, me, reconciliation) => {
    await openReconciliationAs(me, reconciliation);

    expect(head(3)).toBeDisabled();
    expect(
      screen.queryByText(reconciliationShortcuts.hints[0]?.does ?? ''),
    ).not.toBeInTheDocument();
  });

  it('mematikan kotak kepala selagi menyimpan', async () => {
    const held = deferred();
    const { user } = await openReconciliationAs();
    server.use(
      http.put('/api/v1/bank-reconciliations/{bankReconciliationId}', async ({ response }) => {
        await held.promise;
        return response(200).json({ ...balancedDraft, version: 2 });
      }),
    );
    await user.click(head(3));

    await user.click(screen.getByRole('button', { name: text.save }));

    expect(head(3)).toBeDisabled();
    held.resolve();
    await waitFor(() => {
      expect(head(3)).toBeEnabled();
    });
  });
});
