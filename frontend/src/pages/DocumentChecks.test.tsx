import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AccountRef, ManualJournalLine, Me, SalesInvoice } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import {
  type SourceDocumentAdapter,
  cashDisbursements,
  cashReceipts,
  cashTransfers,
  creditNotes,
  customerPayments,
  customerRefunds,
  cycleText,
  manualJournals,
  openingReceivables,
  salesInvoices,
} from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import { confirmPosting } from '../test/cycle';
import {
  cashDisbursement,
  cashReceipt,
  cashTransfer,
  creditNote,
  customerPayment,
  customerRefund,
  manualJournal,
  openingReceivable,
  salesInvoice,
} from '../test/documents';
import { bankCharges, bpo, cash, openingEquity, ppnOut, revenue, salaries } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { server } from '../test/server';

// What a Pemeriksa sees of a Diajukan document before Posting it (#275): what is odd about it,
// and the confirmation that reads it back.

const text = messages.documentChecks;
const cycle = cycleText(salesInvoices);
const money = (amount: string) => formatAmount(amount, 2);

const [line] = salesInvoice.draft().lines;
if (line === undefined) {
  throw new Error('the fixture has a line');
}

/** `count` lines like the fixture's, each changed by `change`. */
const linesLike = (count: number, change: Partial<SalesInvoice['lines'][number]> = {}) =>
  Array.from({ length: count }, (_, index) => ({
    ...line,
    ...change,
    line_no: index + 1,
    description: `Baris uji ${String(index + 1)}`,
  }));

/** A line without its Pusat Biaya. */
function withoutCostCenter<Line extends { cost_center?: unknown }>(source: Line): Line {
  const copy = { ...source };
  delete copy.cost_center;
  return copy;
}

/** One document as these tests open it: its detail page and the body its API answers with. */
interface Shown {
  document: SourceDocumentAdapter<unknown>;
  body: { id: string; draft_code: string; number?: string };
}

/** Opens a document's detail page as `me`, once its head is on screen. */
async function open({ document, body }: Shown, me: Me = admin) {
  const page = document.routes.detail(body.id);
  const path = page.to.replace(/\$\w+/, body.id);
  // Each API path is its entity in kebab case.
  const entity = document.entity.replace(/[A-Z]/g, (capital) => `-${capital.toLowerCase()}`);
  const api = `${window.location.origin}/api/v1/${entity}/:id`;
  server.use(
    signedInAs(me),
    // Untyped on purpose: one handler serves every Source Document.
    http.get(api, () => HttpResponse.json(body)),
  );
  const user = userEvent.setup();
  renderApp(path);
  await screen.findByRole('heading', {
    name: cycleText(document).detailTitle(body.number ?? body.draft_code),
  });
  return user;
}

const invoice = (body: SalesInvoice): Shown => ({ document: salesInvoices, body });

const list = () => screen.queryByRole('region', { name: text.title });

/** Each thing the list says, as it reads. */
const doubts = () =>
  within(screen.getByRole('region', { name: text.title }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);

const lineList = (label: string, ...numbers: number[]) =>
  `${label}: ${text.lines} ${numbers.join(', ')}`;

/** The system date, which decides the month that is running. */
const todayIs = (date: string) => {
  vi.setSystemTime(new Date(`${date}T05:00:00Z`));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // The month of the invoice fixture.
  todayIs('2026-03-20');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Daftar "Perlu diperiksa"', () => {
  const freeAndOld = { invoice_date: '2026-02-28', lines: linesLike(1, { unit_price: '0' }) };

  it('menyebut yang janggal pada faktur Diajukan', async () => {
    await open(invoice(salesInvoice.submitted(freeAndOld)));

    expect(doubts()).toEqual([text.oddDate(formatDate('2026-02-28')), lineList(text.zeroPrice, 1)]);
  });

  it.each([
    { status: 'Draf', body: salesInvoice.draft(freeAndOld) },
    { status: 'Diposting', body: salesInvoice.posted(freeAndOld) },
    { status: 'Dibatalkan', body: salesInvoice.voided(freeAndOld) },
  ])('tidak tampil pada status $status', async ({ body }) => {
    await open(invoice(body));

    expect(list()).not.toBeInTheDocument();
  });

  it('tidak tampil bila tidak ada yang janggal', async () => {
    await open(invoice(salesInvoice.submitted()));

    expect(list()).not.toBeInTheDocument();
  });

  it('menganggap bulan yang sama di tahun lain di luar bulan berjalan', async () => {
    todayIs('2027-03-20');
    await open(invoice(salesInvoice.submitted()));

    expect(doubts()).toEqual([text.oddDate(formatDate('2026-03-10'))]);
  });

  it('menyebut tiap pemeriksaan baris beserta nomor barisnya', async () => {
    const lines = linesLike(3).map((each) => {
      if (each.line_no !== 2) {
        return each;
      }
      const bare = withoutCostCenter({ ...each, unit_price: '0' });
      delete bare.tax_code;
      return bare;
    });
    await open(invoice(salesInvoice.submitted({ lines })));

    expect(doubts()).toEqual([
      lineList(text.zeroPrice, 2),
      lineList(text.untaxed, 2),
      lineList(text.uncentred, 2),
    ]);
  });

  it('tidak menyebut Pusat Biaya bila perusahaan tidak memakainya', async () => {
    const lines = [withoutCostCenter(line)];
    await open(invoice(salesInvoice.submitted({ lines })), {
      ...admin,
      uses_cost_centers: false,
    });

    expect(list()).not.toBeInTheDocument();
  });

  it('menyebut tujuh baris semuanya', async () => {
    await open(invoice(salesInvoice.submitted({ lines: linesLike(7, { unit_price: '0' }) })));

    expect(doubts()).toEqual([lineList(text.zeroPrice, 1, 2, 3, 4, 5, 6, 7)]);
  });

  it('menyebut enam baris pertama lalu jumlah sisanya bila barisnya banyak', async () => {
    await open(invoice(salesInvoice.submitted({ lines: linesLike(9, { unit_price: '0' }) })));

    expect(doubts()).toEqual([`${lineList(text.zeroPrice, 1, 2, 3, 4, 5, 6)} ${text.others(3)}`]);
  });

  it('membawa ke barisnya saat nomor baris ditekan', async () => {
    const lines = linesLike(3, { unit_price: '0' });
    const user = await open(invoice(salesInvoice.submitted({ lines })));

    await user.click(screen.getByRole('button', { name: text.line(3) }));

    expect(screen.getByRole('row', { name: /Baris uji 3/ })).toHaveFocus();
  });

  it('menampilkan dulu baris yang tersembunyi sebelum membawanya ke sana', async () => {
    const lines = linesLike(15).map((each) =>
      each.line_no === 14 ? { ...each, unit_price: '0' } : each,
    );
    const user = await open(invoice(salesInvoice.submitted({ lines })));
    expect(screen.queryByRole('row', { name: /Baris uji 14/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: text.line(14) }));

    expect(screen.getByRole('row', { name: /Baris uji 14/ })).toHaveFocus();
  });

  it('tidak menahan Posting', async () => {
    const posted: string[] = [];
    server.use(
      http.post(`${window.location.origin}/api/v1/sales-invoices/:id/post`, ({ request }) => {
        posted.push(request.url);
        return HttpResponse.json(salesInvoice.posted());
      }),
    );
    const user = await open(invoice(salesInvoice.submitted(freeAndOld)));

    await confirmPosting(user);

    expect(await screen.findByText(cycle.posted('INV/2026/03/0001'))).toBeInTheDocument();
    expect(posted).toHaveLength(1);
    expect(list()).not.toBeInTheDocument();
  });
});

describe('Pemeriksaan baris tiap dokumen', () => {
  // Past every fixture's month, so that each also says its own date.
  beforeEach(() => {
    todayIs('2027-01-05');
  });

  /** One line on each type of Account, the last with the Pusat Biaya the others lack. */
  const perType: [AccountRef, ManualJournalLine['account_type'], boolean][] = [
    [cash, 'ASSET', false],
    [ppnOut, 'LIABILITY', false],
    [openingEquity, 'EQUITY', false],
    [revenue, 'REVENUE', false],
    [salaries, 'EXPENSE', false],
    [bankCharges, 'EXPENSE', true],
  ];
  const sheetLines = (types: typeof perType) =>
    types.map(([account, account_type, centred], index) => ({
      line_no: index + 1,
      account,
      account_type,
      side: 'DEBIT' as const,
      amount: '1000',
      ...(centred ? { cost_center: bpo } : {}),
    }));
  const journalLines = (types: typeof perType) =>
    sheetLines(types).map(({ account, account_type, side, amount, cost_center }) => ({
      account,
      account_type,
      side,
      amount,
      ...(cost_center === undefined ? {} : { cost_center }),
    }));

  const sheets = (types: typeof perType) => {
    const journal = manualJournal.submitted({ lines: journalLines(types) });
    const disbursement = cashDisbursement.submitted({ lines: sheetLines(types) });
    const receipt = cashReceipt.submitted({ lines: sheetLines(types) });
    return [
      {
        name: 'Jurnal Umum',
        shown: { document: manualJournals, body: journal },
        date: journal.journal_date,
      },
      {
        name: 'Kas Keluar',
        shown: { document: cashDisbursements, body: disbursement },
        date: disbursement.document_date,
      },
      {
        name: 'Kas Masuk',
        shown: { document: cashReceipts, body: receipt },
        date: receipt.document_date,
      },
    ];
  };

  it.each(sheets(perType))(
    '$name hanya menyebut baris pendapatan dan beban tanpa Pusat Biaya',
    async ({ shown, date }) => {
      await open(shown);

      expect(doubts()).toEqual([text.oddDate(formatDate(date)), lineList(text.uncentred, 4, 5)]);
    },
  );

  it.each(sheets(perType.slice(0, 3)))(
    '$name diam soal baris akun neraca tanpa Pusat Biaya',
    async ({ shown, date }) => {
      await open(shown);

      expect(doubts()).toEqual([text.oddDate(formatDate(date))]);
    },
  );

  const uncentredFee = cashTransfer.submitted();

  it('Transfer Kas/Bank menyebut biaya transfer tanpa Pusat Biaya', async () => {
    await open({ document: cashTransfers, body: uncentredFee });

    expect(doubts()).toEqual([
      text.oddDate(formatDate(uncentredFee.document_date)),
      text.uncentredFee,
    ]);
  });

  it('menampilkan daftarnya hanya karena biaya transfernya', async () => {
    todayIs('2026-12-20');
    await open({ document: cashTransfers, body: uncentredFee });

    expect(doubts()).toEqual([text.uncentredFee]);
  });

  const noFee = cashTransfer.submitted();
  delete noFee.fee_account;
  delete noFee.fee_amount;
  delete noFee.fee_bearer;

  it.each([
    { name: 'tanpa biaya', body: noFee, me: admin },
    {
      name: 'dengan biaya ber-Pusat Biaya',
      body: cashTransfer.submitted({ fee_cost_center: bpo }),
      me: admin,
    },
    {
      name: 'di perusahaan tanpa Pusat Biaya',
      body: uncentredFee,
      me: { ...admin, uses_cost_centers: false },
    },
  ])('Transfer Kas/Bank $name tidak menyebut Pusat Biaya', async ({ body, me }) => {
    todayIs('2026-12-20');
    await open({ document: cashTransfers, body }, me);

    expect(list()).not.toBeInTheDocument();
  });

  it.each([
    {
      name: 'Saldo Awal Piutang',
      shown: { document: openingReceivables, body: openingReceivable.submitted() },
      date: openingReceivable.draft().document_date,
    },
    {
      name: 'Penerimaan Pelanggan',
      shown: { document: customerPayments, body: customerPayment.submitted() },
      date: customerPayment.draft().document_date,
    },
    {
      name: 'Nota Kredit',
      shown: { document: creditNotes, body: creditNote.submitted() },
      date: creditNote.draft().document_date,
    },
    {
      name: 'Pengembalian Dana Pelanggan',
      shown: { document: customerRefunds, body: customerRefund.submitted() },
      date: customerRefund.draft().document_date,
    },
  ])('$name hanya memeriksa tanggalnya', async ({ shown, date }) => {
    await open(shown);

    expect(doubts()).toEqual([text.oddDate(formatDate(date))]);
  });
});

describe('Konfirmasi Posting membacakan isinya', () => {
  const date = cycle.recapDateLabel;
  const sinar = 'SINAR — PT Sinar Jaya';

  const journal = manualJournal.submitted();
  const bill = salesInvoice.submitted();
  const opening = openingReceivable.submitted();
  const disbursement = cashDisbursement.submitted();
  const receipt = cashReceipt.submitted({ payer: 'PT Bank Central Asia' });
  const transfer = cashTransfer.submitted();
  const payment = customerPayment.submitted();
  const note = creditNote.submitted();
  const refund = customerRefund.submitted();

  it.each([
    {
      name: 'Jurnal Umum',
      shown: { document: manualJournals, body: journal },
      reads: [
        [date, formatDate(journal.journal_date)],
        [messages.manualJournals.totalDebitLabel, money(journal.total_debit)],
      ],
    },
    {
      name: 'Faktur Penjualan',
      shown: invoice(bill),
      reads: [
        [messages.salesInvoices.customerLabel, sinar],
        [date, formatDate(bill.invoice_date)],
        [messages.salesInvoices.totalLabel, money(bill.total)],
      ],
    },
    {
      name: 'Saldo Awal Piutang',
      shown: { document: openingReceivables, body: opening },
      reads: [
        [date, formatDate(opening.document_date)],
        [messages.openingReceivables.totalLabel, money(opening.total)],
      ],
    },
    {
      name: 'Kas Keluar',
      shown: { document: cashDisbursements, body: disbursement },
      reads: [
        [messages.cashDisbursements.payeeLabel, disbursement.payee ?? ''],
        [date, formatDate(disbursement.document_date)],
        [messages.cashDisbursements.netTotalLabel, money(disbursement.net_total)],
      ],
    },
    {
      name: 'Kas Masuk',
      shown: { document: cashReceipts, body: receipt },
      reads: [
        [messages.cashReceipts.payerLabel, 'PT Bank Central Asia'],
        [date, formatDate(receipt.document_date)],
        [messages.cashReceipts.netTotalLabel, money(receipt.net_total)],
      ],
    },
    {
      name: 'Transfer Kas/Bank',
      shown: { document: cashTransfers, body: transfer },
      reads: [
        [date, formatDate(transfer.document_date)],
        [messages.cashTransfers.amountLabel, money(transfer.amount)],
      ],
    },
    {
      name: 'Penerimaan Pelanggan',
      shown: { document: customerPayments, body: payment },
      reads: [
        [messages.customerPayments.customerLabel, sinar],
        [date, formatDate(payment.document_date)],
        [messages.customerPayments.cashReceivedLabel, money(payment.cash_received)],
        // What it settles differs from the cash with a discount, PPh 23, or Kredit used.
        [messages.customerPayments.settledTotalLabel, money(payment.total_settled)],
      ],
    },
    {
      name: 'Nota Kredit',
      shown: { document: creditNotes, body: note },
      reads: [
        [messages.creditNotes.customerLabel, sinar],
        [date, formatDate(note.document_date)],
        [messages.creditNotes.totalLabel, money(note.total)],
      ],
    },
    {
      name: 'Pengembalian Dana Pelanggan',
      shown: { document: customerRefunds, body: refund },
      reads: [
        [messages.customerRefunds.customerLabel, sinar],
        [date, formatDate(refund.document_date)],
        [messages.customerRefunds.amountLabel, money(refund.amount)],
      ],
    },
  ])('$name', async ({ shown, reads }) => {
    const user = await open(shown);

    await user.click(screen.getByRole('button', { name: cycle.post }));
    const question = within(await screen.findByRole('tooltip'));

    const terms = question.getAllByRole('term').map((term) => term.textContent);
    const values = question.getAllByRole('definition').map((value) => value.textContent);
    expect(terms.map((term, index) => [term, values[index]])).toEqual(reads);
  });
});
