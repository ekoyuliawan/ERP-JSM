import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, delay, http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  AccountRef,
  ManualJournalLine,
  Me,
  SalesInvoice,
  SalesInvoiceReview,
} from '../lib/api/client';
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
  customerDeposits,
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
import { sheetArrived } from '../test/sheet';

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

/** What the server says of a Diajukan Faktur Penjualan; nothing unless a test says so. */
const nothing: SalesInvoiceReview = {
  period_open: false,
  customer_npwp_recorded: false,
  po_missing_usual: false,
  price_differences: [],
  po_used: [],
  duplicates: [],
  deposit_tax_differences: [],
};

const serveReview = (review: SalesInvoiceReview | number) =>
  http.get(`${window.location.origin}/api/v1/sales-invoices/:id/review`, () =>
    typeof review === 'number'
      ? new HttpResponse(null, { status: review })
      : HttpResponse.json(review),
  );

/** Opens a document's detail page as `me`, once its head is on screen. */
async function open(
  { document, body }: Shown,
  me: Me = admin,
  review: SalesInvoiceReview | number | null = nothing,
) {
  const page = document.routes.detail(body.id);
  const path = page.to.replace(/\$\w+/, body.id);
  // Each API path is its entity in kebab case.
  const entity = document.entity.replace(/[A-Z]/g, (capital) => `-${capital.toLowerCase()}`);
  const api = `${window.location.origin}/api/v1/${entity}/:id`;
  server.use(
    signedInAs(me),
    // Untyped on purpose: one handler serves every Source Document.
    http.get(api, () => HttpResponse.json(body)),
    // Left to the handler the test gave.
    ...(review === null ? [] : [serveReview(review)]),
  );
  const user = userEvent.setup();
  renderApp(path);
  await screen.findByRole('heading', {
    name: cycleText(document).detailTitle(body.number ?? body.draft_code),
  });
  // Where the server is asked about the document, what it says is in.
  if (review !== null) {
    await waitFor(() => {
      expect(screen.queryByText(text.pending)).not.toBeInTheDocument();
    });
    await sheetArrived();
  }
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

  it.each([
    { what: 'jumlah catatannya', lines: freeAndOld, count: 2 },
    { what: 'tidak apa-apa bila tidak ada catatan', lines: {}, count: 0 },
  ])('pertanyaan Posting, yang menutupinya, menyebut $what', async ({ lines, count }) => {
    const user = await open(invoice(salesInvoice.submitted(lines)));

    await user.click(screen.getByRole('button', { name: cycle.post }));

    const question = within(await screen.findByRole('dialog'));
    expect(
      question.queryAllByText(/catatan di Perlu diperiksa/).map((each) => each.textContent),
    ).toEqual(count === 0 ? [] : [text.stillToCheck(count)]);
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

describe('Catatan server pada faktur Diajukan', () => {
  const earlier = {
    id: '0190f1d2-0000-7000-8000-000000a10001',
    code: 'INV/2026/02/0007',
    invoice_date: '2026-02-10',
  };
  const another = (no: number) => ({
    ...earlier,
    id: `0190f1d2-0000-7000-8000-000000a1000${String(no)}`,
    code: `INV/2026/02/000${String(no)}`,
  });
  const difference = (
    line_no: number,
    change: { unit_price?: string; percent?: string },
  ): SalesInvoiceReview['price_differences'][number] => ({
    line_no,
    item_name: 'Jasa Outsourcing',
    unit_price: '6200000',
    last_price: '6000000',
    percent: '3.3',
    invoice: earlier,
    ...change,
  });
  const priced = (title: string, line_no: number) =>
    `${title}${text.lastWas(money('6000000'))} ${earlier.code} (${text.line(line_no)}).`;

  it('menyebut uang muka yang Kode Pajaknya berbeda, dengan tautan dan barisnya', async () => {
    const depositId = '01926f1e-0000-7000-8000-0000000000d1';
    await open(invoice(salesInvoice.submitted({ lines: linesLike(2) })), admin, {
      ...nothing,
      po_missing_usual: true,
      deposit_tax_differences: [
        {
          customer_deposit_id: depositId,
          number: 'UMP/2026/02/0001',
          tax_code: 'PPN11',
          line_tax_code: 'PPN12',
          line_nos: [1, 2],
        },
      ],
    });
    await screen.findByRole('region', { name: text.title });

    expect(doubts()).toEqual([
      `${text.depositTax}UMP/2026/02/0001 ${text.depositTaxCode('PPN11')} ${text.lineTaxCode('PPN12')}: ${text.lines} 1, 2. ${text.depositTaxEffect}`,
      `${text.poMissing}${text.poMissingHelp}`,
    ]);
    expect(screen.getByRole('link', { name: 'UMP/2026/02/0001' })).toHaveAttribute(
      'href',
      customerDeposits.routes.detail(depositId).to.replace(/\$\w+/, depositId),
    );
    expect(screen.getByRole('button', { name: text.line(2) })).toBeInTheDocument();
  });

  it('menyebut tagihan ganda, No. PO, dan harga yang berbeda dengan tautan fakturnya', async () => {
    await open(invoice(salesInvoice.submitted()), admin, {
      ...nothing,
      duplicates: [another(2)],
      po_missing_usual: true,
      po_used: [3, 4, 5, 6].map(another),
      price_differences: [difference(1, {})],
    });
    await screen.findByRole('region', { name: text.title });

    expect(doubts()).toEqual([
      `${text.duplicate}${text.duplicateHelp} INV/2026/02/0002.`,
      `${text.poMissing}${text.poMissingHelp}`,
      `${text.poUsed}${text.poUsedHelp} INV/2026/02/0003, INV/2026/02/0004, INV/2026/02/0005 ${text.andMore(1)}.`,
      priced(text.priceUp('Jasa Outsourcing', text.percent('3,3')), 1),
    ]);
    expect(screen.getByRole('link', { name: 'INV/2026/02/0002' })).toHaveAttribute(
      'href',
      salesInvoices.routes.detail(another(2).id).to.replace(/\$\w+/, another(2).id),
    );
    expect(screen.getByText(text.count(4))).toBeInTheDocument();
    expect(screen.getByText(text.nonBlocking)).toBeInTheDocument();
  });

  it('menyebut kemungkinan tagihan ganda sebelum catatan barisnya', async () => {
    const lines = linesLike(1, { unit_price: '0' });
    await open(invoice(salesInvoice.submitted({ lines })), admin, {
      ...nothing,
      duplicates: [another(2)],
    });

    expect(doubts()).toEqual([
      `${text.duplicate}${text.duplicateHelp} INV/2026/02/0002.`,
      lineList(text.zeroPrice, 1),
    ]);
  });

  it('menyebut arah selisih, selisih di bawah 0,1%, dan selisih tanpa persen', async () => {
    const lines = linesLike(3);
    const overZero = difference(3, {});
    delete overZero.percent;
    await open(invoice(salesInvoice.submitted({ lines })), admin, {
      ...nothing,
      price_differences: [
        difference(1, { unit_price: '5800000', percent: '-3.3' }),
        difference(2, { unit_price: '6000001', percent: '0.0' }),
        overZero,
      ],
    });
    await screen.findByRole('region', { name: text.title });

    expect(doubts()).toEqual([
      priced(text.priceDown('Jasa Outsourcing', text.percent('3,3')), 1),
      priced(text.priceUp('Jasa Outsourcing', text.underTenth), 2),
      priced(text.priceDiffers('Jasa Outsourcing'), 3),
    ]);
  });

  it('menulis lima harga lalu nomor baris sisanya', async () => {
    await open(invoice(salesInvoice.submitted({ lines: linesLike(7) })), admin, {
      ...nothing,
      price_differences: [1, 2, 3, 4, 5, 6, 7].map((no) => difference(no, {})),
    });
    await screen.findByRole('region', { name: text.title });

    expect(doubts()).toHaveLength(6);
    expect(doubts()[5]).toBe(lineList(text.morePrices, 6, 7));
  });

  it('membawa ke baris yang harganya berbeda', async () => {
    const user = await open(invoice(salesInvoice.submitted({ lines: linesLike(3) })), admin, {
      ...nothing,
      price_differences: [difference(3, {})],
    });

    await user.click(await screen.findByRole('button', { name: text.line(3) }));

    expect(screen.getByRole('row', { name: /Baris uji 3/ })).toHaveFocus();
  });

  it('menyebut yang sudah beres, tanpa hitungan catatan bila tidak ada catatan', async () => {
    await open(invoice(salesInvoice.submitted()), admin, {
      ...nothing,
      period_open: true,
      customer_npwp_recorded: true,
    });
    await screen.findByRole('region', { name: text.title });

    expect(doubts()).toEqual([text.periodOpen('Mar 2026'), text.npwpRecorded]);
    expect(screen.queryByText(text.count(0))).not.toBeInTheDocument();
    expect(screen.queryByText(text.nonBlocking)).not.toBeInTheDocument();
  });

  // On a first load the content is held until they are in, so the card says this only over
  // content that was already on screen: a Draf that has just been submitted.
  it('mengatakan bahwa catatannya masih diperiksa selama server belum menjawab', async () => {
    const draft = salesInvoice.draft();
    const submitted = salesInvoice.submitted({ id: draft.id, version: draft.version + 1 });
    let current: SalesInvoice = draft;
    const api = `${window.location.origin}/api/v1/sales-invoices/:id`;
    const user = await open(invoice(draft), admin, null);
    server.use(
      http.get(api, () => HttpResponse.json(current)),
      http.get(`${api}/review`, async () => {
        await delay('infinite');
        return HttpResponse.json(nothing);
      }),
      http.post(`${api}/submit`, () => {
        current = submitted;
        return HttpResponse.json(submitted);
      }),
    );

    await user.click(screen.getByRole('button', { name: cycle.submit }));

    const region = await screen.findByRole('region', { name: text.title });
    expect(within(region).getByText(text.pending)).toBeInTheDocument();
  });

  it('menawarkan coba lagi saat catatannya gagal dimuat', async () => {
    const user = await open(invoice(salesInvoice.submitted()), admin, 500);
    const region = await screen.findByRole('region', { name: text.title });
    expect(within(region).getByText(text.failed)).toBeInTheDocument();
    server.use(serveReview({ ...nothing, po_missing_usual: true }));

    await user.click(within(region).getByRole('button', { name: text.retry }));

    expect(await screen.findByText(text.poMissingHelp)).toBeInTheDocument();
    expect(screen.queryByText(text.failed)).not.toBeInTheDocument();
  });

  it('tidak bertanya kepada server tentang faktur yang bukan Diajukan', async () => {
    const asked: string[] = [];
    server.events.on('request:start', ({ request }) => {
      asked.push(new URL(request.url).pathname);
    });
    await open(invoice(salesInvoice.draft()));
    await screen.findByRole('button', { name: cycle.submit });
    server.events.removeAllListeners('request:start');

    expect(asked.filter((path) => path.endsWith('/review'))).toEqual([]);
  });
});

describe('Pemeriksaan baris tiap dokumen', () => {
  // Past every fixture's month, so that each also says its own date.
  beforeEach(() => {
    todayIs('2027-01-05');
  });

  /** One line on each type of Account, the last with the Pusat Biaya the others lack. */
  const perType: [AccountRef, NonNullable<ManualJournalLine['account_type']>, boolean][] = [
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
      incomplete: false,
      account,
      account_type,
      side: 'DEBIT' as const,
      amount: '1000',
      ...(centred ? { cost_center: bpo } : {}),
    }));
  const journalLines = (types: typeof perType) =>
    sheetLines(types).map(({ account, account_type, side, amount, cost_center }) => ({
      incomplete: false,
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
    const question = within(await screen.findByRole('dialog'));

    const terms = question.getAllByRole('term').map((term) => term.textContent);
    const values = question.getAllByRole('definition').map((value) => value.textContent);
    expect(terms.map((term, index) => [term, values[index]])).toEqual(reads);
  });
});
