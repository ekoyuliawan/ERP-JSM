import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http as anyRequest } from 'msw';
import { describe, expect, it } from 'vitest';

import type { CashAccount, SalesInvoiceSummary } from '../lib/api/client';
import type { components } from '../lib/api/schema';
import { addDays, formatDate, formatDayMonth, today } from '../lib/dates';
import { messages } from '../lib/messages';
import { admin, signedInAs } from '../test/auth';
import { chooseAction, confirmPosting } from '../test/cycle';
import { deferred } from '../test/deferred';
import { cashReceipt } from '../test/documents';
import { account, idr, noListSummary, sinar, sumber } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import type { Me, Permission } from '../lib/api/client';

const text = messages.home;

/** A User holding exactly these Permissions. */
const holding = (...permissions: Permission[]): Me => ({ ...admin, permissions });

const trail = {
  updated_at: '2026-04-01T02:00:00Z',
  updated_by: { id: admin.id, email: admin.email, name: admin.name },
};

function cashAccount(over: Partial<CashAccount> & { code: string; name: string }): CashAccount {
  return {
    id: `0190f1d2-0000-7000-8000-00000000cb${over.code}`,
    kind: 'BANK',
    account: account('1102', 'Bank BCA'),
    allow_overdraft: false,
    is_active: true,
    balance: '0',
    version: 1,
    ...trail,
    ...over,
  };
}

function serveCash(items: CashAccount[]) {
  return http.get('/api/v1/cash-accounts', ({ response }) =>
    response(200).json({ items, total: items.length, currency: idr }),
  );
}

/**
 * How many documents a list holds for what a count asks of it, by its path: a count asks for one
 * row, so a new kind of document is answered without being named here.
 */
function serveCounts(count: (path: string, query: URLSearchParams) => number) {
  return anyRequest.get('*/api/v1/:list', ({ request }) => {
    const { pathname, searchParams } = new URL(request.url);
    return searchParams.get('page_size') === '1'
      ? HttpResponse.json({ items: [], total: count(pathname, searchParams), currency: idr })
      : undefined;
  });
}

/** The number each list holds that waits for Posting, by its path; no Draf of the User's own. */
const serveWaiting = (totals: Record<string, number>) =>
  serveCounts((path, query) => (query.get('queue') === 'SUBMITTED' ? (totals[path] ?? 0) : 0));

/** Every list of documents answers with nothing waiting. */
const noDocuments = serveWaiting({});

function overdueInvoice(number: string, days: number, outstanding: string): SalesInvoiceSummary {
  return {
    id: `0190f1d2-0000-7000-8000-0000000${number.slice(-4).padStart(5, '0')}`,
    draft_code: 'DRAFT-0001',
    number,
    status: 'POSTED',
    provisional: false,
    customer: sinar,
    invoice_date: '2026-01-01',
    due_date: addDays(today(), -days),
    currency: idr,
    total: outstanding,
    outstanding,
    days_overdue: days,
    awaiting_tax_invoice: false,
    returned: false,
  };
}

/** The list of the overdue, as Beranda asks for it: `total` of them, the first of which are shown. */
function serveOverdue(items: SalesInvoiceSummary[] = [], total = items.length) {
  return anyRequest.get('*/api/v1/sales-invoices', ({ request }) => {
    const { searchParams } = new URL(request.url);
    return searchParams.get('queue') === 'OVERDUE' && searchParams.get('page_size') === '5'
      ? HttpResponse.json({ items, total, summary: noListSummary })
      : undefined;
  });
}

async function section(name: string) {
  return screen.findByRole('region', { name });
}

describe('Beranda: Posisi kas', () => {
  it('menggabung rekening yang tidak muat menjadi Lainnya, yang aktif dan terbesar lebih dulu', async () => {
    server.use(
      signedInAs(holding('cash_account.read')),
      serveCash([
        cashAccount({ code: '01', name: 'Kecil', balance: '100' }),
        cashAccount({ code: '02', name: 'Lama', balance: '900', is_active: false }),
        cashAccount({ code: '03', name: 'Besar', balance: '5000' }),
        cashAccount({ code: '04', name: 'Sedang', balance: '700' }),
        cashAccount({ code: '05', name: 'Mini', balance: '50' }),
      ]),
    );

    renderApp('/');

    const cash = await section(text.cash);
    expect(await within(cash).findByRole('link', { name: '6.750,00' })).toBeInTheDocument();
    expect(
      within(cash)
        .getAllByRole('listitem')
        .map((row) => row.textContent),
    ).toEqual(['Besar5.000,00', 'Sedang700,00', 'Kecil100,00', `${text.otherAccounts(2)}950,00`]);
    expect(within(cash).getByText(text.cashAsOf(formatDate(today()), 'IDR'))).toBeInTheDocument();
  });

  it('menjumlahkan saldo tiap rekening, dan menggabung yang nonaktif tetapi masih bersaldo', async () => {
    server.use(
      signedInAs(holding('cash_account.read')),
      serveCash([
        cashAccount({ code: '01', name: 'BCA Operasional', balance: '98071750.5' }),
        cashAccount({ code: '02', name: 'Kas Kecil', balance: '1500000.25' }),
        cashAccount({ code: '03', name: 'Mandiri Lama', balance: '250000', is_active: false }),
        cashAccount({ code: '04', name: 'BNI Ditutup', is_active: false }),
      ]),
    );

    renderApp('/');

    const cash = await section(text.cash);
    expect(await within(cash).findByRole('link', { name: '99.821.750,75' })).toHaveAttribute(
      'href',
      '/cash-bank/accounts',
    );
    const rows = within(cash).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'BCA Operasional98.071.750,50',
      'Kas Kecil1.500.000,25',
      `${text.otherInactiveAccounts(1)}250.000,00`,
    ]);
  });

  it('tidak menyebut belum ada rekening bila semuanya nonaktif tanpa saldo', async () => {
    server.use(
      signedInAs(holding('cash_account.read')),
      serveCash([cashAccount({ code: '01', name: 'BNI Ditutup', is_active: false })]),
    );

    renderApp('/');

    const cash = await section(text.cash);
    expect(await within(cash).findByText(text.noHeldAccounts)).toBeInTheDocument();
    expect(within(cash).queryByText(text.noCashAccounts)).not.toBeInTheDocument();
  });

  it('membuka Buku Besar Akun rekening itu bagi yang boleh membacanya', async () => {
    server.use(
      signedInAs(holding('cash_account.read', 'journal_entry.read')),
      serveCash([cashAccount({ code: '01', name: 'BCA Operasional', balance: '1000' })]),
    );

    renderApp('/');

    const cash = await section(text.cash);
    expect(await within(cash).findByRole('link', { name: /BCA Operasional/ })).toHaveAttribute(
      'href',
      `/finance/general-ledger?account_id=${account('1102', '').id}`,
    );
  });
});

function agingAmounts(current: string, late: [string, string, string, string], total: string) {
  const [days_1_30, days_31_60, days_61_90, over_90] = late;
  return { current, days_1_30, days_31_60, days_61_90, over_90, total };
}

function serveAging(
  buckets = agingAmounts('0', ['0', '0', '0', '0'], '0'),
  credit = '0',
  balance = '0',
) {
  return http.get('/api/v1/reports/receivables-aging', ({ request, response }) =>
    response(200).json({
      as_of: new URL(request.url).searchParams.get('as_of') ?? '',
      currency: idr,
      customers: [],
      totals: { buckets, credit, balance },
    }),
  );
}

function servePayables(totals = agingAmounts('0', ['0', '0', '0', '0'], '0')) {
  return http.get('/api/v1/reports/payables-aging', ({ request, response }) =>
    response(200).json({
      as_of: new URL(request.url).searchParams.get('as_of') ?? '',
      currency: idr,
      vendors: [],
      totals,
    }),
  );
}

/** Each row of the table of ages as its header and the figures of its cells. */
function agingRows(part: HTMLElement) {
  return within(part)
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .queryAllByRole('cell')
        .concat(within(row).queryAllByRole('rowheader'))
        .map((cell) => cell.textContent)
        .filter((said) => said !== ''),
    );
}

describe('Beranda: Umur Piutang dan Utang', () => {
  it('menyebut keduanya per kelompok umur di satu tabel, dan setiap angka membuka laporannya', async () => {
    server.use(
      signedInAs(holding('financial_report.read')),
      serveAging(
        agingAmounts('1000000', ['500000', '250000', '0', '125000.5'], '1875000.5'),
        '75000',
        '1800000.5',
      ),
      servePayables(agingAmounts('3000', ['1000', '0', '0', '0'], '4000')),
    );

    renderApp('/');

    const aging = await section(text.agingBoth);
    const aged = messages.receivablesAging;
    expect(await within(aging).findByText(text.agingNote)).toBeInTheDocument();
    await within(aging).findByRole('link', { name: '1.800.000,50' });
    expect(agingRows(aging)).toEqual([
      ['1.000.000,00', '3.000,00', aged.current],
      ['500.000,00', '1.000,00', aged.days1To30],
      ['250.000,00', '0,00', aged.days31To60],
      ['0,00', '0,00', aged.days61To90],
      ['125.000,50', '0,00', aged.over90],
      // Negative in parentheses, as the report it opens writes it; Utang has no such line.
      ['(75.000,00)', text.notApplicable, aged.creditLabel],
      ['1.800.000,50', '4.000,00', text.agingTotal],
    ]);
    for (const [amount, href] of [
      ['1.800.000,50', '/sales/receivables-aging'],
      ['4.000,00', '/purchasing/payables-aging'],
    ] as const) {
      expect(within(aging).getByRole('link', { name: amount })).toHaveAttribute('href', href);
    }
    for (const [name, href] of [
      [text.aging, '/sales/receivables-aging'],
      [text.payables, '/purchasing/payables-aging'],
    ] as const) {
      expect(
        within(aging).getByRole('link', { name: `${text.openAging} ${name}` }),
      ).toHaveAttribute('href', href);
    }
  });

  it('hanya memuat sisi yang boleh dibaca, dan menyebut bila sisi itu kosong', async () => {
    server.use(signedInAs(holding('vendor_payment.read')), servePayables(), noDocuments);

    renderApp('/');

    const aging = await section(text.payables);
    expect(await within(aging).findByText(text.noPayables)).toBeInTheDocument();
    expect(within(aging).queryByText(text.receivableColumn)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: text.agingBoth })).not.toBeInTheDocument();
  });

  it('terbuka bagi pembaca Penerimaan Pelanggan dengan piutangnya saja', async () => {
    server.use(signedInAs(holding('customer_payment.read')), serveAging(), noDocuments);

    renderApp('/');

    const aging = await section(text.aging);
    expect(await within(aging).findByText(text.noReceivables)).toBeInTheDocument();
  });
});

function serveCertificates(count: number) {
  const aging = {
    count,
    total: '0',
    age_0_30: '0',
    age_31_60: '0',
    age_61_90: '0',
    age_over_90: '0',
  };
  return http.get('/api/v1/reports/unreceived-withholding-certificates', ({ request, response }) =>
    response(200).json({
      as_of: new URL(request.url).searchParams.get('as_of') ?? '',
      currency: idr,
      rows: [],
      totals: aging,
    }),
  );
}

describe('Beranda: Menunggu Anda', () => {
  it('menghitung dokumen yang boleh diposting User per jenis dan membuka daftarnya yang disaring', async () => {
    server.use(
      signedInAs(
        holding(
          'sales_invoice.read',
          'sales_invoice.post',
          'cash_receipt.read',
          'cash_receipt.post',
          'manual_journal.read',
          'manual_journal.post',
          // Read, not posted: not this User's work.
          'cash_transfer.read',
        ),
      ),
      serveWaiting({
        '/api/v1/sales-invoices': 2,
        '/api/v1/manual-journals': 1284,
        '/api/v1/cash-transfers': 9,
      }),
      serveOverdue(),
    );

    renderApp('/');

    const todo = await section(text.todo);
    const posting = await within(todo).findByRole('list', { name: text.awaitingPost });
    const invoices = await within(posting).findByRole('link', { name: /Faktur Penjualan.*2/ });
    expect(invoices).toHaveAttribute('href', '/sales/invoices?queue=SUBMITTED');
    expect(within(posting).getByRole('link', { name: /Jurnal Umum.*1[.]284/ })).toHaveAttribute(
      'href',
      '/finance/manual-journals?queue=SUBMITTED',
    );
    // Nothing waits there, or it is not theirs to post, so it is not written.
    expect(within(todo).queryByText('Kas Masuk')).not.toBeInTheDocument();
    expect(within(todo).queryByText('Transfer Kas/Bank')).not.toBeInTheDocument();
  });

  it('menghitung yang menunggu persetujuan bagi penyetuju, di atas yang menunggu Posting', async () => {
    const queued: Record<string, Record<string, number>> = {
      AWAITING_APPROVAL: { '/api/v1/sales-invoices': 3 },
      SUBMITTED: { '/api/v1/sales-invoices': 2 },
    };
    server.use(
      signedInAs(
        holding(
          'sales_invoice.read',
          'sales_invoice.approve',
          'sales_invoice.post',
          // Nothing waits for its Approval here, so no row is written for it.
          'ap_bill.read',
          'ap_bill.approve',
          // Posted by this User, not approved.
          'cash_receipt.read',
          'cash_receipt.post',
        ),
      ),
      serveCounts((path, query) => queued[query.get('queue') ?? '']?.[path] ?? 0),
      serveOverdue(),
    );

    renderApp('/');

    const todo = await section(text.todo);
    const approval = await within(todo).findByRole('list', { name: text.awaitingApproval });
    expect(within(approval).getByRole('link', { name: /Faktur Penjualan.*3/ })).toHaveAttribute(
      'href',
      '/sales/invoices?queue=AWAITING_APPROVAL',
    );
    expect(within(approval).getAllByRole('listitem')).toHaveLength(1);
    const posting = within(todo).getByRole('list', { name: text.awaitingPost });
    expect(within(posting).getByRole('link', { name: /Faktur Penjualan.*2/ })).toHaveAttribute(
      'href',
      '/sales/invoices?queue=SUBMITTED',
    );
    expect(
      within(todo)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual([text.awaitingApproval, text.awaitingPost]);
  });

  it('menghitung Draf milik sendiri dan yang dikembalikan, dan membuka daftar yang disaring sama', async () => {
    server.use(
      signedInAs(holding('cash_receipt.read', 'cash_receipt.create')),
      serveCounts((_, query) => {
        expect(query.get('mine')).toBe('true');
        return query.get('returned') === 'true' ? 1 : query.get('status') === 'DRAFT' ? 2 : 0;
      }),
    );

    renderApp('/');

    const todo = await section(text.todo);
    const mine = await within(todo).findByRole('list', { name: text.working });
    const returned = await within(mine).findByRole('link', {
      name: new RegExp(`${text.returned}.*1`),
    });
    expect(returned).toHaveAttribute('href', '/cash-bank/receipts?mine=true&returned=true');
    expect(
      within(mine).getByRole('link', { name: new RegExp(`${text.myDrafts}.*2`) }),
    ).toHaveAttribute('href', '/cash-bank/receipts?status=DRAFT&mine=true');
  });

  it('menawarkan pilihan jenis bila satu baris menghitung beberapa jenis dokumen', async () => {
    server.use(
      signedInAs(
        holding(
          'cash_receipt.read',
          'cash_receipt.create',
          'cash_transfer.read',
          'cash_transfer.create',
        ),
      ),
      serveCounts((path, query) =>
        query.get('status') === 'DRAFT' ? (path.endsWith('receipts') ? 2 : 3) : 0,
      ),
    );
    const user = userEvent.setup();
    const { router } = renderApp('/');

    const todo = await section(text.todo);
    await user.click(
      await within(todo).findByRole('button', { name: new RegExp(`${text.myDrafts}.*5`) }),
    );
    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual([
      text.documentCount('Kas Masuk', 2),
      text.documentCount('Transfer Kas/Bank', 3),
    ]);
    await user.click(
      screen.getByRole('link', { name: text.documentCount('Transfer Kas/Bank', 3) }),
    );

    await waitFor(() => {
      expect(router.state.location.href).toBe('/cash-bank/transfers?status=DRAFT&mine=true');
    });
  });

  it('menghitung Faktur Penjualan tanpa Faktur Pajak dan Bukti Potong belum diterima', async () => {
    const asked: URLSearchParams[] = [];
    server.use(
      signedInAs(holding('sales_invoice.read', 'withholding_certificate.read')),
      serveOverdue(),
      serveCounts((_, query) => {
        asked.push(query);
        return query.get('tax_invoice_recorded') === 'false' ? 4 : 0;
      }),
      serveCertificates(3),
    );

    renderApp('/');

    const todo = await section(text.todo);
    expect(
      await within(todo).findByRole('link', { name: new RegExp(`${text.missingTaxInvoice}.*4`) }),
    ).toHaveAttribute('href', '/sales/invoices?tax_invoice_recorded=missing');
    expect(
      await within(todo).findByRole('link', {
        name: new RegExp(`${text.unreceivedCertificates}.*3`),
      }),
    ).toHaveAttribute('href', '/sales/withholding-certificates#belum-diterima');
    expect(
      within(within(todo).getByRole('list', { name: text.tax })).getAllByRole('link'),
    ).toHaveLength(2);
    // Only the count is asked for.
    expect(asked.map((query) => query.get('page_size'))).toEqual(['1']);
  });

  it('menghitung Uang Muka Pelanggan tanpa Faktur Pajak dan membuka daftarnya yang disaring', async () => {
    server.use(
      signedInAs(holding('customer_deposit.read')),
      serveCounts((_, query) => (query.get('tax_invoice_recorded') === 'false' ? 5 : 0)),
    );

    renderApp('/');

    const todo = await section(text.todo);
    expect(
      await within(todo).findByRole('link', {
        name: new RegExp(`${text.missingDepositTaxInvoice}.*5`),
      }),
    ).toHaveAttribute('href', '/sales/deposits?tax_invoice_recorded=missing');
  });

  it('menyebut bahwa tidak ada yang menunggu', async () => {
    server.use(
      signedInAs(holding('sales_invoice.read', 'withholding_certificate.read')),
      serveOverdue(),
      noDocuments,
      serveCertificates(0),
    );

    renderApp('/');

    const todo = await section(text.todo);
    expect(await within(todo).findByText(text.nothingToDo)).toBeInTheDocument();
    expect(within(todo).queryByRole('link')).not.toBeInTheDocument();
    // Nor a heading with nothing under it.
    expect(within(todo).queryByText(text.working)).not.toBeInTheDocument();
    expect(within(todo).queryByText(text.awaitingPost)).not.toBeInTheDocument();
    expect(within(todo).queryByText(text.tax)).not.toBeInTheDocument();
  });
});

describe('Beranda: Faktur yang lewat jatuh tempo', () => {
  it('menyebut yang paling lama lewat dengan hari dan sisanya, dan membuka antreannya', async () => {
    server.use(
      signedInAs(holding('sales_invoice.read')),
      serveOverdue(
        [
          overdueInvoice('INV/2026/02/0009', 33, '2275777500'),
          overdueInvoice('INV/2026/03/0011', 3, '67099500.5'),
        ],
        7,
      ),
      noDocuments,
    );

    renderApp('/');

    const overdue = await section(text.overdueInvoices);
    const table = await within(overdue).findByRole('table', { name: text.overdueInvoices });
    expect(
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) =>
          within(row)
            .getAllByRole('cell')
            .map((cell) => cell.textContent),
        ),
    ).toEqual([
      [sinar.name, 'INV/2026/02/0009', messages.documentList.days(33), '2.275.777.500,00'],
      [sinar.name, 'INV/2026/03/0011', messages.documentList.days(3), '67.099.500,50'],
    ]);
    expect(within(overdue).getByRole('link', { name: text.seeInvoices(7) })).toHaveAttribute(
      'href',
      '/sales/invoices?queue=OVERDUE',
    );
  });

  it('menyebut bila tidak ada yang lewat, tanpa tautan ke antrean kosong', async () => {
    server.use(signedInAs(holding('sales_invoice.read')), serveOverdue(), noDocuments);

    renderApp('/');

    const overdue = await section(text.overdueInvoices);
    expect(await within(overdue).findByText(text.noOverdueInvoices)).toBeInTheDocument();
    expect(within(overdue).queryByRole('link')).not.toBeInTheDocument();
  });
});

type AgingInvoice = components['schemas']['AgingInvoice'];

function agingDocument(
  kind: AgingInvoice['kind'],
  days: number,
  outstanding: string,
  index: number,
): AgingInvoice {
  return {
    kind,
    id: `0190f1d2-0000-7000-8000-0000000a000${String(index)}`,
    number: `DOK/${String(index)}`,
    invoice_date: '2026-01-01',
    due_date: addDays(today(), -days),
    days_overdue: Math.max(0, days),
    outstanding,
    bucket: days > 0 ? 'DAYS_1_30' : 'CURRENT',
  };
}

/** Umur Piutang whose one Pelanggan owes these documents, each `[kind, days overdue, sisa]`. */
function serveOwed(...documents: [AgingInvoice['kind'], number, string][]) {
  return http.get('/api/v1/reports/receivables-aging', ({ response }) =>
    response(200).json({
      as_of: today(),
      currency: idr,
      customers: [
        {
          customer: sinar,
          invoices: documents.map(([kind, days, sisa], index) =>
            agingDocument(kind, days, sisa, index),
          ),
          buckets: agingAmounts('0', ['0', '0', '0', '0'], '0'),
          credit: '0',
          balance: '0',
        },
      ],
      totals: {
        buckets: agingAmounts('0', ['0', '0', '0', '0'], '0'),
        credit: '0',
        balance: '0',
      },
    }),
  );
}

describe('Beranda: Uang Muka Pelanggan dan Saldo Awal Piutang yang lewat', () => {
  const reader = () => signedInAs(holding('sales_invoice.read', 'customer_payment.read'));
  const invoices = () => serveOverdue([overdueInvoice('INV/2026/02/0009', 33, '100')]);
  const otherLine = (part: HTMLElement) => within(part).queryByText(/yang lewat:/);

  it('menyebut jumlah dokumen dan sisanya, tanpa faktur penjualan dan yang belum jatuh tempo', async () => {
    server.use(
      reader(),
      invoices(),
      noDocuments,
      serveOwed(
        ['SALES_INVOICE', 33, '100'],
        ['CUSTOMER_DEPOSIT', 5, '30000000'],
        ['CUSTOMER_DEPOSIT', 0, '999'],
        ['OPENING_RECEIVABLE', 400, '2750000.25'],
      ),
    );

    renderApp('/');

    const overdue = await section(text.overdueInvoices);
    const link = await within(overdue).findByRole('link', { name: '2 dokumen, 32.750.000,25' });
    expect(link).toHaveAttribute('href', '/sales/receivables-aging');
    expect(link.parentElement).toHaveTextContent(
      'Uang Muka Pelanggan dan Saldo Awal Piutang yang lewat: 2 dokumen, 32.750.000,25',
    );
  });

  it.each([
    ['CUSTOMER_DEPOSIT', 'Uang Muka Pelanggan'],
    ['OPENING_RECEIVABLE', 'Saldo Awal Piutang'],
  ] as const)('hanya menyebut jenis yang ada: %s', async (kind, name) => {
    server.use(reader(), invoices(), noDocuments, serveOwed([kind, 1, '500']));

    renderApp('/');

    const overdue = await section(text.overdueInvoices);
    const link = await within(overdue).findByRole('link', { name: '1 dokumen, 500,00' });
    expect(link.parentElement?.textContent).toBe(`${name} yang lewat: 1 dokumen, 500,00`);
  });

  it('tanpa baris bila tidak ada dokumen lain yang lewat', async () => {
    server.use(
      reader(),
      invoices(),
      noDocuments,
      serveOwed(['SALES_INVOICE', 33, '100'], ['CUSTOMER_DEPOSIT', 0, '999']),
    );

    renderApp('/');

    const overdue = await section(text.overdueInvoices);
    await within(overdue).findByRole('table', { name: text.overdueInvoices });
    expect(otherLine(overdue)).not.toBeInTheDocument();
  });

  it('tetap menyebutnya saat tidak ada Faktur Penjualan yang lewat', async () => {
    server.use(reader(), serveOverdue(), noDocuments, serveOwed(['CUSTOMER_DEPOSIT', 2, '500']));

    renderApp('/');

    const overdue = await section(text.overdueInvoices);
    expect(await within(overdue).findByText(text.noOverdueInvoices)).toBeInTheDocument();
    expect(within(overdue).getByRole('link', { name: '1 dokumen, 500,00' })).toBeInTheDocument();
  });

  it('tidak meminta Umur Piutang bagi yang tidak boleh membacanya', async () => {
    let asked = 0;
    server.use(
      signedInAs(holding('sales_invoice.read')),
      invoices(),
      noDocuments,
      anyRequest.get('*/api/v1/reports/receivables-aging', () => {
        asked += 1;
        return HttpResponse.json(null, { status: 403 });
      }),
    );

    renderApp('/');

    const overdue = await section(text.overdueInvoices);
    await within(overdue).findByRole('table', { name: text.overdueInvoices });
    expect(otherLine(overdue)).not.toBeInTheDocument();
    expect(asked).toBe(0);
  });

  it('tanpa baris selagi Umur Piutang gagal dimuat', async () => {
    server.use(
      reader(),
      invoices(),
      noDocuments,
      anyRequest.get('*/api/v1/reports/receivables-aging', () =>
        HttpResponse.json(null, { status: 500 }),
      ),
    );

    renderApp('/');

    const overdue = await section(text.overdueInvoices);
    await within(overdue).findByRole('table', { name: text.overdueInvoices });
    expect(await screen.findByText(text.agingLoadFailed)).toBeInTheDocument();
    expect(otherLine(overdue)).not.toBeInTheDocument();
  });
});

/** Umur Utang whose one Vendor owes a bill due on each day, counted from today. */
function serveDueBills(days: number[]) {
  return http.get('/api/v1/reports/payables-aging', ({ response }) =>
    response(200).json({
      as_of: today(),
      currency: idr,
      vendors: [
        {
          vendor: sumber,
          bills: days.map((day, index) => ({
            kind: 'AP_BILL',
            id: `0190f1d2-0000-7000-8000-0000000b000${String(index)}`,
            number: `BILL/${String(index)}`,
            vendor_bill_number: `V-${String(index)}`,
            bill_date: today(),
            due_date: addDays(today(), day),
            days_overdue: Math.max(0, -day),
            outstanding: String(1000 + index),
            bucket: day < 0 ? 'DAYS_1_30' : 'CURRENT',
          })),
          buckets: agingAmounts('0', ['0', '0', '0', '0'], '0'),
        },
      ],
      totals: agingAmounts('1', ['0', '0', '0', '0'], '1'),
    }),
  );
}

describe('Beranda: Utang jatuh tempo 7 hari ke depan', () => {
  it('menyebut yang jatuh tempo dari hari ini sampai 7 hari lagi, yang terdekat lebih dulu', async () => {
    server.use(
      signedInAs(holding('vendor_payment.read', 'ap_bill.read')),
      serveDueBills([7, -1, 8, 0]),
      noDocuments,
    );

    renderApp('/');

    const due = await section(text.duePayables);
    const table = await within(due).findByRole('table', { name: text.duePayables });
    expect(
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) =>
          within(row)
            .getAllByRole('cell')
            .map((cell) => cell.textContent),
        ),
    ).toEqual([
      [sumber.name, formatDayMonth(today()), '1.003,00'],
      [sumber.name, formatDayMonth(addDays(today(), 7)), '1.000,00'],
    ]);
    expect(within(table).getAllByRole('link', { name: sumber.name })[0]).toHaveAttribute(
      'href',
      '/purchasing/bills/0190f1d2-0000-7000-8000-0000000b0003',
    );
  });

  it('membuka Umur Utang, bukan tagihannya, bagi yang tidak boleh membaca Tagihan Vendor', async () => {
    server.use(signedInAs(holding('financial_report.read')), serveDueBills([1]), noDocuments);

    renderApp('/');

    const due = await section(text.duePayables);
    expect(await within(due).findByRole('link', { name: sumber.name })).toHaveAttribute(
      'href',
      '/purchasing/payables-aging',
    );
  });

  it('menyebut lima yang terdekat dan sisanya ada di Umur Utang', async () => {
    server.use(
      signedInAs(holding('vendor_payment.read')),
      serveDueBills([1, 2, 3, 4, 5, 6, 7]),
      noDocuments,
    );

    renderApp('/');

    const due = await section(text.duePayables);
    expect(await within(due).findByRole('link', { name: text.moreDuePayables(2) })).toHaveAttribute(
      'href',
      '/purchasing/payables-aging',
    );
    expect(within(due).getAllByRole('row')).toHaveLength(6);
  });
});

/** The requests sent to the API, apart from the one for the User. */
function requestsSent() {
  const paths: string[] = [];
  server.events.on('request:start', ({ request }) => {
    const { pathname } = new URL(request.url);
    if (pathname !== '/api/v1/me') {
      paths.push(pathname);
    }
  });
  return paths;
}

describe('Beranda menurut izin', () => {
  it('tidak menampilkan bagian tanpa izin dan tidak memintanya ke server', async () => {
    const sent = requestsSent();
    server.use(signedInAs(holding('cash_receipt.read', 'cash_receipt.post')), noDocuments);

    renderApp('/');

    expect(await within(await section(text.todo)).findByText(text.nothingToDo)).toBeInTheDocument();
    for (const name of [
      text.cash,
      text.overdueInvoices,
      text.aging,
      text.payables,
      text.agingBoth,
      text.duePayables,
    ]) {
      expect(screen.queryByRole('region', { name })).not.toBeInTheDocument();
    }
    expect(sent).toEqual(['/api/v1/cash-receipts']);
  });

  it('memberi User tanpa satu pun bagian tautan ke halaman yang boleh ia buka', async () => {
    const sent = requestsSent();
    server.use(signedInAs(holding('customer.read', 'account.read')));

    renderApp('/');

    const pages = await section(text.pages);
    expect(
      within(pages)
        .getAllByRole('link')
        .map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      [messages.nav.customers, '/sales/customers'],
      [messages.nav.chartOfAccounts, '/finance/accounts'],
      [messages.nav.health, '/settings/health'],
    ]);
    expect(sent).toEqual([]);
  });

  it('menawarkan Buat dokumen berisi dokumen yang boleh dibuat User, dan tanpa izin membuat tidak sama sekali', async () => {
    server.use(
      signedInAs(holding('sales_invoice.read', 'sales_invoice.create', 'manual_journal.create')),
      serveOverdue(),
      noDocuments,
    );
    const user = userEvent.setup();
    const { unmount } = renderApp('/');
    await user.click(await screen.findByRole('button', { name: text.createDocument }));
    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual([
      'Faktur Penjualan',
      'Jurnal Umum',
    ]);
    // Under the module each belongs to, as the menu has them; a module with nothing has no heading.
    const menu = within(screen.getByRole('menu'));
    expect(menu.getByText(messages.nav.sales)).toBeInTheDocument();
    expect(menu.getByText(messages.nav.finance)).toBeInTheDocument();
    expect(menu.queryByText(messages.nav.purchasing)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Faktur Penjualan' })).toHaveAttribute(
      'href',
      '/sales/invoices/new',
    );
    unmount();

    server.use(signedInAs(holding('sales_invoice.read')));
    renderApp('/');
    await section(text.todo);
    expect(screen.queryByRole('button', { name: text.createDocument })).not.toBeInTheDocument();
  });

  it('menulis di Bantuan hanya pertanyaan tentang bagian yang dimiliki User', async () => {
    server.use(signedInAs(holding('customer.read')));
    const user = userEvent.setup();
    const { unmount } = renderApp('/');
    await section(text.pages);
    await user.click(screen.getByRole('button', { name: messages.help.title }));
    expect(screen.queryByText(messages.help.home.waiting.question)).not.toBeInTheDocument();
    expect(screen.queryByText(messages.help.home.create.question)).not.toBeInTheDocument();
    expect(screen.queryByText(messages.help.home.figures.question)).not.toBeInTheDocument();
    unmount();

    server.use(
      signedInAs(holding('sales_invoice.read', 'sales_invoice.create')),
      serveOverdue(),
      noDocuments,
    );
    renderApp('/');
    await section(text.todo);
    await user.click(screen.getByRole('button', { name: messages.help.title }));
    expect(await screen.findByText(messages.help.home.waiting.question)).toBeInTheDocument();
    expect(screen.getByText(messages.help.home.create.question)).toBeInTheDocument();
    expect(screen.queryByText(messages.help.home.approve.question)).not.toBeInTheDocument();
  });

  it('menjelaskan Setujui di Bantuan bagi penyetuju', async () => {
    server.use(
      signedInAs(holding('sales_invoice.read', 'sales_invoice.approve')),
      serveOverdue(),
      noDocuments,
    );
    const user = userEvent.setup();
    renderApp('/');
    await section(text.todo);

    await user.click(screen.getByRole('button', { name: messages.help.title }));

    expect(await screen.findByText(messages.help.home.approve.question)).toBeInTheDocument();
  });
});

const serverError = () =>
  HttpResponse.json(
    { type: 'about:blank', title: 'Internal Server Error', status: 500, code: 'INTERNAL' },
    { status: 500 },
  );

describe('Beranda saat sebagian gagal dimuat', () => {
  it('menampilkan seluruh isi bersama sesudah tiap bagian dijawab atau gagal', async () => {
    const answer = deferred();
    server.use(
      signedInAs(holding('cash_account.read', 'financial_report.read')),
      serveCash([cashAccount({ code: '01', name: 'BCA Operasional', balance: '1000' })]),
      anyRequest.get('*/api/v1/reports/receivables-aging', serverError),
      anyRequest.get('*/api/v1/reports/payables-aging', async () => {
        await answer.promise;
        return HttpResponse.json({
          as_of: '2026-04-15',
          currency: idr,
          vendors: [],
          totals: agingAmounts('0', ['0', '0', '0', '0'], '0'),
        });
      }),
    );
    renderApp('/');

    // The cash is answered and one side has failed, while the other side is still on its way.
    const account = await screen.findByText('BCA Operasional');
    const failure = await screen.findByText(text.agingLoadFailed);
    expect(account).not.toBeVisible();
    expect(failure).not.toBeVisible();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole('region', { name: text.cash })).not.toBeInTheDocument();

    answer.resolve();

    await waitFor(() => {
      expect(account).toBeVisible();
    });
    expect(screen.getByText(text.agingLoadFailed)).toBeVisible();
    // The parts that still say nothing are gone with the outline.
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('menahan lagi isi pada kunjungan berikutnya selagi bagian yang gagal diminta ulang', async () => {
    const again = deferred();
    let asked = 0;
    server.use(
      signedInAs(holding('cash_account.read')),
      anyRequest.get('*/api/v1/cash-accounts', async () => {
        asked += 1;
        if (asked > 1) {
          await again.promise;
        }
        return serverError();
      }),
    );
    const { router } = renderApp('/');
    expect(await screen.findByText(text.cashLoadFailed)).toBeVisible();

    await act(() => router.navigate({ to: '/cash-bank/accounts' }));
    await act(() => router.navigate({ to: '/' }));

    // The part draws its outline until it is answered, which is not its last size.
    await waitFor(() => {
      expect(document.querySelectorAll('[aria-busy="true"]').length).toBeGreaterThan(0);
    });
    expect(screen.queryByRole('region', { name: text.cash })).not.toBeInTheDocument();

    again.resolve();
    expect(await screen.findByText(text.cashLoadFailed)).toBeVisible();
  });

  it('menawarkan Coba lagi pada bagian yang gagal saja', async () => {
    let failing = true;
    server.use(
      signedInAs(holding('cash_account.read', 'financial_report.read')),
      serveCash([cashAccount({ code: '01', name: 'BCA Operasional', balance: '1000' })]),
      servePayables(),
      anyRequest.get('*/api/v1/reports/receivables-aging', () => {
        if (failing) {
          return serverError();
        }
        return HttpResponse.json({
          as_of: '2026-04-15',
          currency: idr,
          customers: [],
          totals: {
            buckets: agingAmounts('0', ['0', '0', '0', '0'], '0'),
            credit: '0',
            balance: '0',
          },
        });
      }),
    );
    const user = userEvent.setup();
    renderApp('/');

    const aging = await section(text.agingBoth);
    expect(await within(aging).findByText(text.agingLoadFailed)).toBeInTheDocument();
    // The other side stays in the table.
    expect(
      await within(aging).findByRole('link', { name: `${text.openAging} ${text.payables}` }),
    ).toBeInTheDocument();
    const cash = await section(text.cash);
    expect(await within(cash).findByText('BCA Operasional')).toBeInTheDocument();
    expect(within(cash).queryByRole('button', { name: messages.retry })).not.toBeInTheDocument();

    failing = false;
    await user.click(within(aging).getByRole('button', { name: messages.retry }));

    expect(await within(aging).findByText(text.noReceivables)).toBeInTheDocument();
    expect(within(aging).queryByText(text.agingLoadFailed)).not.toBeInTheDocument();
  });

  it('tetap menulis pekerjaan yang terhitung, dan memuat ulang yang gagal saja', async () => {
    let failing = true;
    const asked: string[] = [];
    server.use(
      signedInAs(
        holding(
          'cash_receipt.read',
          'cash_receipt.post',
          'cash_transfer.read',
          'cash_transfer.post',
        ),
      ),
      anyRequest.get('*/api/v1/cash-receipts', () => {
        asked.push('receipts');
        return HttpResponse.json({ items: [], total: 2, currency: idr });
      }),
      anyRequest.get('*/api/v1/cash-transfers', () => {
        asked.push('transfers');
        return failing ? serverError() : HttpResponse.json({ items: [], total: 5, currency: idr });
      }),
    );
    const user = userEvent.setup();
    renderApp('/');

    const todo = await section(text.todo);
    const failure = text.todoLoadFailed([text.waitingPost('Transfer Kas/Bank')]);
    expect(await within(todo).findByText(failure)).toBeInTheDocument();
    expect(await within(todo).findByText('Kas Masuk')).toBeInTheDocument();
    expect(within(todo).queryByText(text.nothingToDo)).not.toBeInTheDocument();

    failing = false;
    asked.length = 0;
    await user.click(within(todo).getByRole('button', { name: messages.retry }));

    expect(await within(todo).findByText('Transfer Kas/Bank')).toBeInTheDocument();
    expect(within(todo).queryByRole('alert')).not.toBeInTheDocument();
    expect(asked).toEqual(['transfers']);
  });

  it('tidak menulis jumlah gabungan yang salah satu jenisnya gagal dihitung', async () => {
    server.use(
      signedInAs(
        holding(
          'cash_receipt.read',
          'cash_receipt.create',
          'cash_transfer.read',
          'cash_transfer.create',
        ),
      ),
      anyRequest.get('*/api/v1/cash-receipts', () =>
        HttpResponse.json({ items: [], total: 2, currency: idr }),
      ),
      anyRequest.get('*/api/v1/cash-transfers', serverError),
    );
    renderApp('/');

    const todo = await section(text.todo);
    expect(
      await within(todo).findByText(text.todoLoadFailed([text.returned, text.myDrafts])),
    ).toBeInTheDocument();
    expect(within(todo).queryByRole('list')).not.toBeInTheDocument();
  });
});

describe('Beranda setelah Posting dan Void', () => {
  it('memperbarui saldo dan jumlah yang menunggu', async () => {
    let status: 'SUBMITTED' | 'POSTED' | 'VOIDED' = 'SUBMITTED';
    const balances = { SUBMITTED: '1000000', POSTED: '1200000', VOIDED: '1000000' };
    server.use(
      signedInAs(admin),
      anyRequest.get('*/api/v1/cash-accounts', () =>
        HttpResponse.json({
          items: [cashAccount({ code: '01', name: 'BCA', balance: balances[status] })],
          total: 1,
          currency: idr,
        }),
      ),
      serveAging(),
      servePayables(),
      serveCertificates(0),
      serveOverdue(),
      anyRequest.get('*/api/v1/cash-receipts', ({ request }) => {
        const waiting =
          status === 'SUBMITTED' && new URL(request.url).searchParams.get('queue') === 'SUBMITTED';
        return HttpResponse.json({ items: [], total: waiting ? 1 : 0, currency: idr });
      }),
      noDocuments,
      http.get('/api/v1/cash-receipts/{cashReceiptId}', ({ response }) =>
        response(200).json(
          status === 'SUBMITTED'
            ? cashReceipt.submitted()
            : status === 'POSTED'
              ? cashReceipt.posted()
              : cashReceipt.voided(),
        ),
      ),
      http.post('/api/v1/cash-receipts/{cashReceiptId}/post', ({ response }) => {
        status = 'POSTED';
        return response(200).json(cashReceipt.posted());
      }),
      http.post('/api/v1/cash-receipts/{cashReceiptId}/void', ({ response }) => {
        status = 'VOIDED';
        return response(200).json(cashReceipt.voided());
      }),
    );
    const user = userEvent.setup();
    // Data stays fresh for good, so only an invalidation can change what Beranda shows.
    const { router } = renderApp('/', { staleTime: Infinity });
    const id = cashReceipt.submitted().id;
    const home = () => router.navigate({ to: '/' });
    const receipt = () =>
      router.navigate({ to: '/cash-bank/receipts/$cashReceiptId', params: { cashReceiptId: id } });
    const shows = async (balance: string, waiting: boolean) => {
      const cash = await section(text.cash);
      await within(cash).findByRole('link', { name: balance });
      const todo = await section(text.todo);
      if (waiting) {
        await within(todo).findByText('Kas Masuk');
      } else {
        await within(todo).findByText(text.nothingToDo);
      }
    };

    await shows('1.000.000,00', true);
    await act(receipt);
    await confirmPosting(user);
    await screen.findByRole('heading', { name: /BKM\/BCA\/2026\/12\/0001/ });
    await act(home);
    await shows('1.200.000,00', false);

    await act(receipt);
    await chooseAction(user, messages.sourceDocument('Kas Masuk').void);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah input');
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.sourceDocument('Kas Masuk').confirmVoid,
      }),
    );
    await waitFor(() => {
      expect(status).toBe('VOIDED');
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await act(home);
    await shows('1.000.000,00', false);
  });
});

describe('Beranda: Jurnal Umum belum dibalik', () => {
  const lastMonthEnd = () => addDays(`${today().slice(0, 7)}-01`, -1);
  const serveUnreversed = (asked: URLSearchParams[]) =>
    serveCounts((path, query) => {
      if (query.get('queue') !== 'UNREVERSED') {
        return 0;
      }
      expect(path).toBe('/api/v1/manual-journals');
      asked.push(query);
      return 2;
    });

  it('menghitung yang bertanggal sebelum bulan ini dan membuka antreannya', async () => {
    const asked: URLSearchParams[] = [];
    server.use(
      signedInAs(holding('manual_journal.read', 'manual_journal.create')),
      serveUnreversed(asked),
    );

    renderApp('/');

    const mine = await within(await section(text.todo)).findByRole('list', { name: text.working });
    expect(
      await within(mine).findByRole('link', {
        name: new RegExp(`${text.unreversedJournals}.*2`),
      }),
    ).toHaveAttribute(
      'href',
      `/finance/manual-journals?queue=UNREVERSED&date_to=${lastMonthEnd()}`,
    );
    expect(asked[0]?.get('date_to')).toBe(lastMonthEnd());
  });

  it('tidak dihitung bagi yang hanya boleh membaca', async () => {
    const asked: URLSearchParams[] = [];
    server.use(signedInAs(holding('manual_journal.read')), serveUnreversed(asked));

    renderApp('/');

    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText(text.unreversedJournals)).not.toBeInTheDocument();
    expect(asked).toHaveLength(0);
  });
});
