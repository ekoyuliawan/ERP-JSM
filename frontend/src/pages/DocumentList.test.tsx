import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { messages } from '../lib/messages';
import {
  type SourceDocumentAdapter,
  type SourceDocumentType,
  apBills,
  vendorDeposits,
  cashDisbursements,
  manualJournals,
  openingPayables,
  openingReceivables,
  salesInvoices,
  sourceDocuments,
  vendorPayments,
} from '../lib/sourceDocuments';
import { typeDate } from '../test/date';
import { admin, signedInAs } from '../test/auth';
import { deferred } from '../test/deferred';
import { chooseQueue, openDates, openFilters, openView } from '../test/filters';
import {
  cashDisbursement,
  cashReceipt,
  cashTransfer,
  creditNote,
  customerDeposit,
  customerPayment,
  apBill,
  vendorDeposit,
  customerRefund,
  manualJournal,
  openingPayable,
  openingReceivable,
  salesInvoice,
  vendorPayment,
} from '../test/documents';
import { bcaRef, idr, mitra, sinar } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { retryButton } from '../test/retryButton';
import { chooseOption } from '../test/select';
import { server } from '../test/server';

// The list module of every Source Document, driven through each document's list page: the
// same status filter, date range, warning, and paged table.
const text = messages.documentForm;

/** One document's list as these tests drive it. */
interface Case {
  document: SourceDocumentAdapter<unknown>;
  page: string;
  api: string;
  /** One row of its list, shown by its draft code. */
  summary: { draft_code: string; [field: string]: unknown };
  /** Its date range: the search keys and the labels of their inputs. */
  range: { label: string; from: string; to: string; fromLabel: string; toLabel: string };
  emptyFiltered: string;
}

const cases: Case[] = [
  {
    document: manualJournals,
    page: '/finance/manual-journals',
    api: '/api/v1/manual-journals',
    summary: {
      id: '0190f1d2-0000-7000-8000-00000000a001',
      draft_code: 'DRAFT-0002',
      journal_date: '2026-12-10',
      description: 'Gaji Desember',
      status: 'DRAFT',
      currency: idr,
      total_debit: '1500000.5',
      total_credit: '1500000.5',
    },
    range: {
      label: messages.manualJournals.dateLabel,
      from: 'date_from',
      to: 'date_to',
      fromLabel: messages.manualJournals.dateFromLabel,
      toLabel: messages.manualJournals.dateToLabel,
    },
    emptyFiltered: messages.manualJournals.emptyFiltered,
  },
  {
    document: salesInvoices,
    page: '/sales/invoices',
    api: '/api/v1/sales-invoices',
    summary: {
      id: '0190f1d2-0000-7000-8000-00000000f001',
      draft_code: 'DRAFT-0001',
      status: 'DRAFT',
      customer: sinar,
      invoice_date: '2026-03-10',
      due_date: '2026-04-09',
      currency: idr,
      total: '13320000',
    },
    range: {
      label: messages.salesInvoices.invoiceDateLabel,
      from: 'invoice_date_from',
      to: 'invoice_date_to',
      fromLabel: messages.salesInvoices.invoiceDateFromLabel,
      toLabel: messages.salesInvoices.invoiceDateToLabel,
    },
    emptyFiltered: messages.salesInvoices.emptyFiltered,
  },
  {
    document: openingReceivables,
    page: '/sales/opening-receivables',
    api: '/api/v1/opening-receivables',
    summary: {
      id: '0190f1d2-0000-7000-8000-00000000d001',
      draft_code: 'DRAFT-0001',
      status: 'DRAFT',
      document_date: '2026-01-01',
      currency: idr,
      total: '18320000.5',
      line_count: 2,
    },
    range: {
      label: messages.openingReceivables.dateLabel,
      from: 'date_from',
      to: 'date_to',
      fromLabel: messages.openingReceivables.dateFromLabel,
      toLabel: messages.openingReceivables.dateToLabel,
    },
    emptyFiltered: messages.openingReceivables.emptyFiltered,
  },
  {
    document: cashDisbursements,
    page: '/cash-bank/disbursements',
    api: '/api/v1/cash-disbursements',
    summary: {
      id: '0190f1d2-0000-7000-8000-00000000e001',
      draft_code: 'DRAFT-0001',
      status: 'DRAFT',
      cash_account: bcaRef,
      document_date: '2026-12-10',
      currency: idr,
      net_total: '1000000.5',
    },
    range: {
      label: messages.cashDisbursements.dateLabel,
      from: 'date_from',
      to: 'date_to',
      fromLabel: messages.cashDisbursements.dateFromLabel,
      toLabel: messages.cashDisbursements.dateToLabel,
    },
    emptyFiltered: messages.cashDisbursements.emptyFiltered,
  },
  {
    document: apBills,
    page: '/purchasing/bills',
    api: '/api/v1/ap-bills',
    summary: {
      id: '0190f1d2-0000-7000-8000-00000000b001',
      draft_code: 'DRAFT-0001',
      status: 'DRAFT',
      vendor: mitra,
      vendor_bill_number: 'INV/2026/031',
      bill_date: '2026-03-10',
      posting_date: '2026-03-12',
      due_date: '2026-04-09',
      currency: idr,
      total: '11100000',
    },
    range: {
      label: messages.apBills.postingDateLabel,
      from: 'posting_date_from',
      to: 'posting_date_to',
      fromLabel: messages.apBills.postingDateFromLabel,
      toLabel: messages.apBills.postingDateToLabel,
    },
    emptyFiltered: messages.apBills.emptyFiltered,
  },
  {
    document: vendorDeposits,
    page: '/purchasing/deposits',
    api: '/api/v1/vendor-deposits',
    summary: {
      id: '0190f1d2-0000-7000-8000-00000000b401',
      draft_code: 'DRAFT-0001',
      status: 'DRAFT',
      vendor: mitra,
      vendor_bill_number: 'DP/2026/007',
      bill_date: '2026-03-10',
      posting_date: '2026-03-12',
      due_date: '2026-04-09',
      currency: idr,
      total: '11100000',
    },
    range: {
      label: messages.vendorDeposits.postingDateLabel,
      from: 'posting_date_from',
      to: 'posting_date_to',
      fromLabel: messages.vendorDeposits.postingDateFromLabel,
      toLabel: messages.vendorDeposits.postingDateToLabel,
    },
    emptyFiltered: messages.vendorDeposits.emptyFiltered,
  },
  {
    document: openingPayables,
    page: '/purchasing/opening-payables',
    api: '/api/v1/opening-payables',
    summary: {
      id: '0190f1d2-0000-7000-8000-00000000d201',
      draft_code: 'DRAFT-0001',
      status: 'DRAFT',
      document_date: '2026-01-01',
      currency: idr,
      total: '18320000.5',
      line_count: 2,
    },
    range: {
      label: messages.openingPayables.dateLabel,
      from: 'date_from',
      to: 'date_to',
      fromLabel: messages.openingPayables.dateFromLabel,
      toLabel: messages.openingPayables.dateToLabel,
    },
    emptyFiltered: messages.openingPayables.emptyFiltered,
  },
  {
    document: vendorPayments,
    page: '/purchasing/payments',
    api: '/api/v1/vendor-payments',
    summary: {
      id: '0190f1d2-0000-7000-8000-00000000b101',
      draft_code: 'DRAFT-0001',
      status: 'DRAFT',
      vendor: mitra,
      cash_account: bcaRef,
      document_date: '2026-03-20',
      currency: idr,
      total_cash: '10900000',
    },
    range: {
      label: messages.vendorPayments.dateLabel,
      from: 'date_from',
      to: 'date_to',
      fromLabel: messages.vendorPayments.dateFromLabel,
      toLabel: messages.vendorPayments.dateToLabel,
    },
    emptyFiltered: messages.vendorPayments.emptyFiltered,
  },
];

describe.each(cases)(
  'Daftar $document.label',
  ({ document, page, api, summary, range, emptyFiltered }) => {
    const cycle = messages.sourceDocument(document.label);

    function serveList(items: object[], total = items.length) {
      const queries: Record<string, string>[] = [];
      server.use(
        signedInAs(admin),
        http.get(`${window.location.origin}${api}`, ({ request }) => {
          queries.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
          return HttpResponse.json({ items, total });
        }),
        // A list may offer filters of its own, such as Pelanggan.
        http.get(`${window.location.origin}${api}/filter-options`, () =>
          HttpResponse.json({ customers: [], cash_accounts: [], vendors: [] }),
        ),
      );
      return queries;
    }

    function lastQuery(queries: Record<string, string>[]) {
      const last = queries.at(-1);
      if (last === undefined) {
        throw new Error('no list request');
      }
      return last;
    }

    it('menyimpan halaman, status, dan rentang tanggal di URL dan mengirimnya ke server', async () => {
      const queries = serveList([summary], 120);
      const user = userEvent.setup();
      renderApp(page);
      await screen.findByText(summary.draft_code);

      await user.click(within(screen.getByTitle('2')).getByRole('button'));
      await waitFor(() => {
        expect(lastQuery(queries)).toEqual({ page: '2', page_size: '50' });
      });
      // A different filter has different pages, so it starts from the first.
      await openFilters(user);
      await chooseOption(
        user,
        window.document.body,
        cycle.statusLabel,
        messages.documentStatus.DRAFT,
      );
      await openDates(user, range.label);
      await typeDate(user, screen.getByLabelText(range.fromLabel), '1/12/2026');
      await typeDate(user, screen.getByLabelText(range.toLabel), '31/12/2026');

      const filters = { status: 'DRAFT', [range.from]: '2026-12-01', [range.to]: '2026-12-31' };
      await waitFor(() => {
        expect(lastQuery(queries)).toEqual({ page: '1', page_size: '50', ...filters });
      });
      expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual(filters);
    });

    it('memperingatkan rentang tanggal yang tidak urut tanpa memanggil server', async () => {
      const queries = serveList([summary]);
      renderApp(`${page}?${range.from}=2026-12-31&${range.to}=2026-12-01`);

      expect(await screen.findByText(text.invalidRange)).toBeInTheDocument();
      expect(screen.queryByText(summary.draft_code)).not.toBeInTheDocument();
      expect(queries).toHaveLength(0);
    });

    it('menyebut filter bila tidak ada dokumen yang cocok', async () => {
      serveList([]);
      renderApp(`${page}?status=VOIDED`);

      expect(await screen.findByText(emptyFiltered)).toBeInTheDocument();
    });
  },
);

// Every Source Document, not only those driven above: a new one does not type-check until listed.
interface Listed {
  text: { title: string; create: string; empty: string };
  /** Its Draf, shown as a row of its list. */
  fixtures: { draft(): { draft_code: string } };
}

const everyDocument: Readonly<Record<SourceDocumentType, Listed>> = {
  MANUAL_JOURNAL: { text: messages.manualJournals, fixtures: manualJournal },
  SALES_INVOICE: { text: messages.salesInvoices, fixtures: salesInvoice },
  CUSTOMER_DEPOSIT: { text: messages.customerDeposits, fixtures: customerDeposit },
  OPENING_RECEIVABLE: { text: messages.openingReceivables, fixtures: openingReceivable },
  CASH_DISBURSEMENT: { text: messages.cashDisbursements, fixtures: cashDisbursement },
  CASH_RECEIPT: { text: messages.cashReceipts, fixtures: cashReceipt },
  CASH_TRANSFER: { text: messages.cashTransfers, fixtures: cashTransfer },
  CUSTOMER_PAYMENT: { text: messages.customerPayments, fixtures: customerPayment },
  CREDIT_NOTE: { text: messages.creditNotes, fixtures: creditNote },
  CUSTOMER_REFUND: { text: messages.customerRefunds, fixtures: customerRefund },
  AP_BILL: { text: messages.apBills, fixtures: apBill },
  VENDOR_DEPOSIT: { text: messages.vendorDeposits, fixtures: vendorDeposit },
  VENDOR_PAYMENT: { text: messages.vendorPayments, fixtures: vendorPayment },
  OPENING_PAYABLE: { text: messages.openingPayables, fixtures: openingPayable },
};

/** Every document's list and its filter options, answered by `answer`. */
function serveEveryList(answer: (info: { request: Request }) => Response | Promise<Response>) {
  server.use(
    signedInAs(admin),
    // Asked by the bar over the list, not by the list.
    http.get(`${window.location.origin}/api/v1/fiscal-years`, () =>
      HttpResponse.json({ items: [], total: 0 }),
    ),
    http.get(`${window.location.origin}/api/v1/:documents`, answer),
    http.get(`${window.location.origin}/api/v1/:documents/filter-options`, () =>
      HttpResponse.json({ customers: [], cash_accounts: [], vendors: [] }),
    ),
  );
}

it.each(Object.values(sourceDocuments))(
  'menawarkan pembuatan $label sebagai tombol utama',
  async (document) => {
    serveEveryList(() => HttpResponse.json({ items: [], total: 0 }));
    renderApp(document.routes.list.to);

    const create = await screen.findByRole('link', {
      name: everyDocument[document.type].text.create,
    });
    expect(create).toHaveAttribute('href', document.routes.create.to);
    expect(create).toHaveClass('ant-btn-primary');
  },
);

it.each(Object.values(sourceDocuments))(
  'Daftar $label yang gagal dimuat tetap utuh, tidak mengaku kosong, dan menawarkan Coba lagi',
  async (document) => {
    const { text: listText, fixtures } = everyDocument[document.type];
    const cycle = messages.sourceDocument(document.label);
    let failing = true;
    serveEveryList(() =>
      failing
        ? new HttpResponse(null, { status: 500 })
        : HttpResponse.json({ items: [fixtures.draft()], total: 1 }),
    );
    const user = userEvent.setup();
    renderApp(document.routes.list.to);

    expect(await screen.findByText(cycle.loadFailed)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: listText.title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: listText.create })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: messages.documentList.filter })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText(listText.empty)).not.toBeInTheDocument();

    failing = false;
    await user.click(screen.getByRole('button', { name: messages.retry }));

    expect(await screen.findByText(fixtures.draft().draft_code)).toBeInTheDocument();
    expect(screen.queryByText(cycle.loadFailed)).not.toBeInTheDocument();
  },
);

describe('Daftar Source Document yang sedang atau gagal dimuat ulang', () => {
  const { text: listText, fixtures } = everyDocument.SALES_INVOICE;
  const cycle = messages.sourceDocument(salesInvoices.label);
  const page = salesInvoices.routes.list.to;
  const found = () => HttpResponse.json({ items: [fixtures.draft()], total: 1 });
  const broken = () => new HttpResponse(null, { status: 500 });

  it('menahan Coba lagi di tempatnya, sibuk dan berfokus, selama memuat ulang', async () => {
    const held = deferred();
    let requests = 0;
    serveEveryList(async () => {
      requests += 1;
      if (requests === 1) {
        return broken();
      }
      await held.promise;
      return found();
    });
    const user = userEvent.setup();
    renderApp(page);
    await screen.findByText(cycle.loadFailed);

    await user.click(retryButton());

    expect(retryButton()).toHaveClass('ant-btn-loading');
    expect(retryButton()).toHaveFocus();
    expect(screen.getByText(cycle.loadFailed)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    held.resolve();
    expect(await screen.findByText(fixtures.draft().draft_code)).toBeInTheDocument();
    // Coba lagi is gone: the focus stays in the page instead of going back to its start.
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('menahan fokus di isi halaman bila tabel hilang karena halaman berikutnya gagal', async () => {
    serveEveryList(({ request }) =>
      new URL(request.url).searchParams.get('page') === '2'
        ? broken()
        : HttpResponse.json({ items: [fixtures.draft()], total: 120 }),
    );
    const user = userEvent.setup();
    renderApp(page);
    await screen.findByText(fixtures.draft().draft_code);

    await user.click(within(screen.getByTitle('2')).getByRole('button'));

    expect(await screen.findByText(cycle.loadFailed)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('mempertahankan baris yang sudah tampil bersama pesan gagal dan Coba lagi', async () => {
    let failing = false;
    serveEveryList(() => (failing ? broken() : found()));
    const user = userEvent.setup();
    renderApp(page);
    await screen.findByText(fixtures.draft().draft_code);

    failing = true;
    await openFilters(user);
    await chooseOption(user, document.body, cycle.statusLabel, messages.documentStatus.POSTED);
    await screen.findByText(cycle.loadFailed);
    // Back to a filter already loaded: its rows show at once, and reloading them fails.
    await chooseOption(user, document.body, cycle.statusLabel, messages.documentForm.allStatuses);

    await waitFor(() => {
      expect(screen.getByText(fixtures.draft().draft_code)).toBeInTheDocument();
      expect(screen.getByText(cycle.loadFailed)).toBeInTheDocument();
    });
    failing = false;
    await user.click(retryButton());
    await waitFor(() => {
      expect(screen.queryByText(cycle.loadFailed)).not.toBeInTheDocument();
    });
    expect(screen.getByText(fixtures.draft().draft_code)).toBeInTheDocument();
  });

  it('tidak mengaku kosong sebelum server menjawab', async () => {
    const first = deferred();
    const unfiltered = deferred();
    let requests = 0;
    serveEveryList(async () => {
      requests += 1;
      await (requests === 1 ? first : unfiltered).promise;
      return HttpResponse.json({ items: [], total: 0 });
    });
    renderApp(page);

    expect(await screen.findByRole('heading', { name: listText.title })).toBeInTheDocument();
    expect(screen.queryByText(listText.empty)).not.toBeInTheDocument();
    first.resolve();
    expect(await screen.findByText(listText.empty)).toBeInTheDocument();
  });

  it('tidak mengaku kosong dari jawaban saringan sebelumnya selama saringan baru dimuat', async () => {
    const held = deferred();
    serveEveryList(async ({ request }) => {
      if (!new URL(request.url).searchParams.has('status')) {
        await held.promise;
      }
      return HttpResponse.json({ items: [], total: 0 });
    });
    const user = userEvent.setup();
    renderApp(`${page}?status=POSTED`);
    const { emptyFiltered } = messages.salesInvoices;
    await screen.findByText(emptyFiltered);

    await openFilters(user);
    await chooseOption(user, document.body, cycle.statusLabel, messages.documentForm.allStatuses);

    await waitFor(() => {
      expect(screen.queryByText(emptyFiltered)).not.toBeInTheDocument();
    });
    expect(screen.queryByText(listText.empty)).not.toBeInTheDocument();
    held.resolve();
    expect(await screen.findByText(listText.empty)).toBeInTheDocument();
  });
});

// What the list module does the same for every document, driven once through Faktur Penjualan,
// the one with two date ranges and filters of its own.
describe('Daftar Faktur Penjualan', () => {
  const list = messages.salesInvoices;
  const page = salesInvoices.routes.list.to;
  const api = `${window.location.origin}/api/v1/sales-invoices`;

  function serveInvoices(items: object[] = [salesInvoice.draft()], total = items.length) {
    const queries: Record<string, string>[] = [];
    server.use(
      signedInAs(admin),
      http.get(api, ({ request }) => {
        queries.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
        return HttpResponse.json({ items, total });
      }),
      http.get(`${api}/filter-options`, () => HttpResponse.json({ customers: [sinar] })),
    );
    return queries;
  }
  const address = () => Object.fromEntries(new URLSearchParams(window.location.search));
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('membuka dokumen dari mana saja di barisnya, dan nomornya tetap tautan', async () => {
    const draft = salesInvoice.draft();
    serveInvoices([draft]);
    server.use(http.get(`${api}/${draft.id}`, () => HttpResponse.json(draft)));
    const user = userEvent.setup();
    renderApp(page);

    const link = await screen.findByRole('link', { name: draft.draft_code });
    expect(link).toHaveAttribute('href', `${page}/${draft.id}`);
    // Ctrl + klik di luar tautan bukan permintaan membuka di halaman ini.
    await user.keyboard('{Control>}');
    await user.click(screen.getByRole('cell', { name: /Sinar/ }));
    await user.keyboard('{/Control}');
    expect(window.location.pathname).toBe(page);
    // Menyeret untuk menyalin teks juga berakhir dengan klik.
    window.getSelection()?.selectAllChildren(screen.getByRole('cell', { name: /Sinar/ }));
    fireEvent.click(screen.getByRole('cell', { name: /Sinar/ }));
    expect(window.location.pathname).toBe(page);
    window.getSelection()?.removeAllRanges();

    await user.click(screen.getByRole('cell', { name: /Sinar/ }));
    await waitFor(() => {
      expect(window.location.pathname).toBe(`${page}/${draft.id}`);
    });
  });

  it('tidak merender semua Pelanggan sekaligus pada filter yang panjang', async () => {
    serveInvoices();
    const many = Array.from({ length: 200 }, (_, index) => ({
      id: `0190f1d2-0000-7000-8000-0000000c${String(index).padStart(4, '0')}`,
      code: `C${String(index)}`,
      name: `PT Pelanggan ${String(index)}`,
    }));
    server.use(http.get(`${api}/filter-options`, () => HttpResponse.json({ customers: many })));
    const user = userEvent.setup();
    renderApp(page);

    await screen.findByRole('row', { name: new RegExp(salesInvoice.draft().draft_code) });
    const filters = await openFilters(user);
    await user.click(
      within(filters).getByRole('combobox', { name: messages.salesInvoices.customerLabel }),
    );
    await screen.findAllByText('C0 — PT Pelanggan 0');

    expect(document.querySelectorAll('.ant-select-item-option').length).toBeLessThan(50);
  });

  it('mencoret total dokumen yang Dibatalkan, bukan total dokumen lain', async () => {
    const draft = salesInvoice.draft();
    serveInvoices([
      draft,
      { ...draft, id: sinar.id, draft_code: 'DRAFT-0009', status: 'VOIDED', total: '8325000' },
    ]);
    renderApp(page);

    const row = async (code: string) =>
      within(await screen.findByRole('row', { name: new RegExp(code) }));
    expect((await row('DRAFT-0009')).getByRole('deletion')).toHaveTextContent('8.325.000,00');
    expect((await row(draft.draft_code)).queryByRole('deletion')).not.toBeInTheDocument();
  });

  const chips = () =>
    within(screen.getByRole('list', { name: messages.documentList.filtersOn }))
      .getAllByRole('listitem')
      .map((chip) => chip.textContent);
  const removeFilter = (label: string, value: string) =>
    screen.getByRole('button', { name: `Hapus filter ${label}: ${value}` });

  it('menampilkan filter yang aktif sebagai keping, dan menghapusnya satu per satu', async () => {
    const queries = serveInvoices();
    const user = userEvent.setup();
    renderApp(
      `${page}?status=POSTED&customer_id=${sinar.id}&due_date_from=2026-12-01&due_date_to=2026-12-31`,
    );
    await screen.findByText(`Pelanggan: ${sinar.name}`);

    expect(chips()).toEqual([
      `Pelanggan: ${sinar.name}`,
      'Status: Diposting',
      'Jatuh tempo: 1 Des – 31 Des 2026',
    ]);
    await user.click(removeFilter('Status', 'Diposting'));

    await waitFor(() => {
      expect(queries.at(-1)).toEqual({
        page: '1',
        page_size: '50',
        customer_id: sinar.id,
        due_date_from: '2026-12-01',
        due_date_to: '2026-12-31',
      });
    });
    expect(chips()).toEqual([`Pelanggan: ${sinar.name}`, 'Jatuh tempo: 1 Des – 31 Des 2026']);
    // Kepingnya hilang: fokus pindah ke tombol yang mengisinya, tidak kembali ke awal halaman.
    expect(screen.getByRole('button', { name: messages.documentList.filter })).toHaveFocus();

    await user.click(removeFilter('Jatuh tempo', '1 Des – 31 Des 2026'));
    await waitFor(() => {
      expect(address()).toEqual({ customer_id: sinar.id });
    });
  });

  it('menghapus semua filter sekaligus, juga antrean dan rentang tanggalnya', async () => {
    const queries = serveInvoices();
    const user = userEvent.setup();
    renderApp(
      `${page}?customer_id=${sinar.id}&invoice_date_from=2026-12-01&tax_invoice_recorded=missing`,
    );
    await screen.findByText(`Pelanggan: ${sinar.name}`);
    expect(screen.getByRole('button', { name: /^Tanggal faktur: / })).toHaveTextContent(
      'Sejak 1 Des 2026',
    );

    await user.click(screen.getByRole('button', { name: messages.documentList.clear }));

    await waitFor(() => {
      expect(queries.at(-1)).toEqual({ page: '1', page_size: '50' });
    });
    expect(address()).toEqual({});
    expect(
      screen.queryByRole('list', { name: messages.documentList.filtersOn }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Tanggal faktur: / })).toHaveTextContent(
      messages.documentList.allDates,
    );
    // Tombolnya hilang: fokus tinggal di isi halaman, tidak kembali ke awal.
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('menawarkan Hapus semua filter bila tidak ada yang cocok', async () => {
    serveInvoices([]);
    const user = userEvent.setup();
    renderApp(`${page}?status=SUBMITTED`);
    await screen.findByText(list.emptyFiltered);

    await user.click(screen.getByRole('button', { name: text.clearFilters }));

    expect(await screen.findByText(list.empty)).toBeInTheDocument();
    expect(address()).toEqual({});
    // Tombolnya hilang: fokus tetap di isi halaman, tidak kembali ke awal dokumen.
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('menawarkan halaman terakhir bila halaman yang dibuka sudah kosong', async () => {
    // Dokumen terakhir di halaman 3 baru saja diposting dari antrean ini.
    const queries = serveInvoices([], 67);
    const user = userEvent.setup();
    renderApp(`${page}?status=SUBMITTED&page=3`);
    await screen.findByText(messages.documentList.emptyPage);
    expect(screen.queryByText(list.emptyFiltered)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: messages.documentList.lastPage }));

    await waitFor(() => {
      // Alamat lama menyebut antrean lewat status; yang diminta antreannya.
      expect(queries.at(-1)).toEqual({ page: '2', page_size: '50', queue: 'SUBMITTED' });
    });
  });

  it('berpindah antrean tanpa melepas filter lain, dan tidak mengulangnya sebagai keping', async () => {
    const queries = serveInvoices();
    const user = userEvent.setup();
    renderApp(`${page}?customer_id=${sinar.id}&settlement_status=PAID`);
    await screen.findByText(`Pelanggan: ${sinar.name}`);
    const queue = (name: string) => screen.getByRole('radio', { name });
    expect(queue(messages.documentList.allQueue)).toBeChecked();

    await chooseQueue(user, messages.documentList.submittedQueue);
    await waitFor(() => {
      expect(queries.at(-1)).toEqual({
        page: '1',
        page_size: '50',
        customer_id: sinar.id,
        settlement_status: 'PAID',
        queue: 'SUBMITTED',
      });
    });
    expect(queue(messages.documentList.submittedQueue)).toBeChecked();
    // Saringan lain tetap, karena jumlah di tiap antrean mengikutinya, dan antrean bukan keping.
    expect(chips()).toEqual([
      `Pelanggan: ${sinar.name}`,
      `Status: ${messages.settlement.status.PAID}`,
    ]);

    await chooseQueue(user, messages.documentList.missingTaxInvoiceQueue);
    await waitFor(() => {
      expect(address()).toEqual({
        customer_id: sinar.id,
        settlement_status: 'PAID',
        queue: 'NO_TAX_INVOICE',
      });
    });

    await chooseQueue(user, messages.documentList.allQueue);
    await waitFor(() => {
      expect(address()).toEqual({ customer_id: sinar.id, settlement_status: 'PAID' });
    });
  });

  it('membuang ketikan yang bukan tanggal saat Bulan ini atau Semua tanggal ditekan', async () => {
    serveInvoices();
    const user = userEvent.setup();
    renderApp(page);
    await screen.findByText(salesInvoice.draft().draft_code);
    const dates = await openDates(user, list.invoiceDateLabel);
    const from = () => screen.getByLabelText(list.invoiceDateFromLabel);

    const allDates = within(dates).getByRole('button', { name: messages.documentList.allDates });

    // Rentangnya masih kosong, jadi nilainya sendiri tidak berubah.
    await typeDate(user, from(), 'abc');
    expect(screen.getByText(messages.date.unreadable)).toBeInTheDocument();
    await user.click(allDates);
    await waitFor(() => {
      expect(from()).toHaveValue('');
    });
    expect(screen.queryByText(messages.date.unreadable)).not.toBeInTheDocument();

    await typeDate(user, from(), 'abc');
    await user.click(within(dates).getByRole('button', { name: text.thisMonth }));
    await waitFor(() => {
      expect(from()).not.toHaveValue('abc');
    });
    expect(screen.queryByText(messages.date.unreadable)).not.toBeInTheDocument();

    await user.click(allDates);
    await waitFor(() => {
      expect(address()).toEqual({});
    });
  });

  it('tidak membuka dokumen dengan klik yang menutup pilihan atau kalender', async () => {
    const draft = salesInvoice.draft();
    serveInvoices([draft]);
    server.use(http.get(`${api}/${draft.id}`, () => HttpResponse.json(draft)));
    const user = userEvent.setup();
    renderApp(page);
    await screen.findByText(draft.draft_code);
    const cell = () => screen.getByRole('cell', { name: /Sinar/ });

    await openFilters(user);
    const status = screen.getByRole('combobox', { name: /Status/ });
    await user.click(status);
    expect(status).toHaveAttribute('aria-expanded', 'true');
    await user.click(cell());
    expect(window.location.pathname).toBe(page);

    await openDates(user, list.invoiceDateLabel);
    await user.click(screen.getByLabelText(list.invoiceDateFromLabel));
    await screen.findByText('Hari ini');
    await user.click(cell());
    expect(window.location.pathname).toBe(page);

    // Klik berikutnya, tanpa apa pun yang terbuka, membuka dokumennya.
    await user.click(cell());
    await waitFor(() => {
      expect(window.location.pathname).toBe(`${page}/${draft.id}`);
    });
  });

  it('mengisi satu rentang dengan Bulan ini atau Bulan lalu, dan menekannya lagi melepasnya', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // Akhir bulan: satu bulan sebelum 31 Maret adalah Februari, bukan 3 Maret.
    vi.setSystemTime(new Date(2027, 2, 31, 10, 0));
    const queries = serveInvoices();
    const user = userEvent.setup();
    renderApp(page);
    await screen.findByText(salesInvoice.draft().draft_code);
    const dates = await openDates(user, list.invoiceDateLabel);
    const invoiceDate = () => within(within(dates).getByRole('group'));
    const button = (name: string) => invoiceDate().getByRole('button', { name, pressed: false });

    await user.click(button(text.thisMonth));
    const march = { invoice_date_from: '2027-03-01', invoice_date_to: '2027-03-31' };
    await waitFor(() => {
      expect(queries.at(-1)).toEqual({ page: '1', page_size: '50', ...march });
    });
    expect(screen.getByLabelText(list.invoiceDateFromLabel)).toHaveValue('1 Mar 2027');
    expect(invoiceDate().getByRole('button', { pressed: true })).toHaveTextContent(text.thisMonth);

    await user.click(button(text.lastMonth));
    const february = { invoice_date_from: '2027-02-01', invoice_date_to: '2027-02-28' };
    await waitFor(() => {
      expect(address()).toEqual(february);
    });

    await user.click(invoiceDate().getByRole('button', { name: text.lastMonth, pressed: true }));
    await waitFor(() => {
      expect(address()).toEqual({});
    });
  });

  const invoices = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...salesInvoice.draft(),
      id: `0190f1d2-0000-7000-8000-00000000f0${String(index + 10)}`,
      draft_code: `DRAFT-00${String(index + 10)}`,
    }));
  const code = (name: string) => screen.getByRole('link', { name });

  it('memberi tabel satu perhentian Tab: panah, Home, dan End berpindah baris, Enter membuka', async () => {
    const items = invoices(4);
    serveInvoices(items);
    server.use(http.get(`${api}/:id`, () => HttpResponse.json(items[2])));
    const user = userEvent.setup();
    renderApp(page);
    await screen.findByText('DRAFT-0010');

    // Sesudah kepala kolom terakhir yang mengurutkan, satu Tab masuk ke baris.
    screen.getByRole('columnheader', { name: messages.settlement.outstandingColumn }).focus();
    await user.tab();
    expect(code('DRAFT-0010')).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(code('DRAFT-0012')).toHaveFocus();
    await user.keyboard('{End}{ArrowDown}');
    expect(code('DRAFT-0013')).toHaveFocus();
    await user.keyboard('{Home}{ArrowUp}');
    expect(code('DRAFT-0010')).toHaveFocus();

    await user.keyboard('{ArrowDown}{ArrowDown}');
    // Satu Tab melewati semua baris, dan Shift Tab kembali ke baris yang tadi.
    await user.tab();
    expect(document.activeElement?.closest('table')).toBeNull();
    await user.tab({ shift: true });
    expect(code('DRAFT-0012')).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(window.location.pathname).toBe(`${page}/${items[2]?.id ?? ''}`);
    });
  });

  const heads = () => screen.getAllByRole('columnheader').map((head) => head.textContent);

  it('mengingat kolom dan jarak baris pilihan pengguna di peramban, untuk daftar itu saja', async () => {
    serveInvoices();
    const user = userEvent.setup();
    const { unmount } = renderApp(page);
    await screen.findByText(salesInvoice.draft().draft_code);
    expect(heads()).toContain(list.taxInvoiceColumn);

    const view = within(await openView(user));
    // Yang mengenali satu baris tidak bisa disembunyikan.
    for (const always of ['Kode', list.customerLabel, list.totalLabel]) {
      expect(view.getByRole('checkbox', { name: always })).toBeDisabled();
    }
    await user.click(view.getByRole('checkbox', { name: list.taxInvoiceColumn }));
    await user.click(view.getByRole('radio', { name: messages.documentList.rowHeights.compact }));
    expect(heads()).not.toContain(list.taxInvoiceColumn);
    unmount();

    renderApp(page);
    await screen.findByText(salesInvoice.draft().draft_code);
    expect(heads()).not.toContain(list.taxInvoiceColumn);
    const again = within(await openView(user));
    expect(again.getByRole('checkbox', { name: list.taxInvoiceColumn })).not.toBeChecked();
    expect(again.getByRole('radio', { name: 'Rapat' })).toBeChecked();

    await user.click(again.getByRole('checkbox', { name: list.taxInvoiceColumn }));
    expect(heads()).toContain(list.taxInvoiceColumn);
    expect(Object.keys(window.localStorage)).toEqual(['erp-jsm.list.sales-invoice']);
  });

  it('tetap terbuka bila simpanan kolomnya rusak', async () => {
    window.localStorage.setItem('erp-jsm.list.sales-invoice', '{"columns":');
    serveInvoices();
    renderApp(page);
    await screen.findByText(salesInvoice.draft().draft_code);
    expect(heads()).toContain(list.taxInvoiceColumn);
  });

  it('mendahulukan kolom pilihan pengguna atas kolom yang dilepas jendela sempit', async () => {
    // Jendela 1200px, tempat kolom Faktur Pajak dilepas.
    const real = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const most = /max-width: ([\d.]+)px/.exec(query)?.[1];
      return Object.assign(real(query), {
        matches: most !== undefined && Number(most) >= 1200,
      });
    });
    serveInvoices();
    const user = userEvent.setup();
    renderApp(page);
    await screen.findByText(salesInvoice.draft().draft_code);
    expect(heads()).not.toContain(list.taxInvoiceColumn);

    const taxInvoice = async () =>
      within(await openView(user)).getByRole('checkbox', { name: list.taxInvoiceColumn });
    // Panelnya menyebut yang benar-benar tampil, bukan pilihan awal.
    expect(await taxInvoice()).not.toBeChecked();
    await user.click(await taxInvoice());
    expect(heads()).toContain(list.taxInvoiceColumn);
    expect(await taxInvoice()).toBeChecked();
  });
});
