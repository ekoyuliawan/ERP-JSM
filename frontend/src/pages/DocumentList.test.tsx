import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import {
  type SourceDocumentAdapter,
  type SourceDocumentType,
  cashDisbursements,
  manualJournals,
  openingReceivables,
  salesInvoices,
  sourceDocuments,
} from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import { bcaRef, idr, sinar } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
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
  range: { from: string; to: string; fromLabel: string; toLabel: string };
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
      from: 'date_from',
      to: 'date_to',
      fromLabel: messages.cashDisbursements.dateFromLabel,
      toLabel: messages.cashDisbursements.dateToLabel,
    },
    emptyFiltered: messages.cashDisbursements.emptyFiltered,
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
          HttpResponse.json({ customers: [], cash_accounts: [] }),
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
      await user.click(screen.getByRole('combobox', { name: cycle.statusLabel }));
      await user.click(await screen.findByTitle(messages.documentStatus.SUBMITTED));
      await user.type(screen.getByLabelText(range.fromLabel), '2026-12-01');
      await user.type(screen.getByLabelText(range.toLabel), '2026-12-31');

      const filters = { status: 'SUBMITTED', [range.from]: '2026-12-01', [range.to]: '2026-12-31' };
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
const createLabels: Readonly<Record<SourceDocumentType, string>> = {
  MANUAL_JOURNAL: messages.manualJournals.create,
  SALES_INVOICE: messages.salesInvoices.create,
  OPENING_RECEIVABLE: messages.openingReceivables.create,
  CASH_DISBURSEMENT: messages.cashDisbursements.create,
  CASH_RECEIPT: messages.cashReceipts.create,
  CASH_TRANSFER: messages.cashTransfers.create,
  CUSTOMER_PAYMENT: messages.customerPayments.create,
  CREDIT_NOTE: messages.creditNotes.create,
  CUSTOMER_REFUND: messages.customerRefunds.create,
};

it.each(Object.values(sourceDocuments))(
  'menawarkan pembuatan $label sebagai tombol utama',
  async (document) => {
    server.use(
      signedInAs(admin),
      http.get(`${window.location.origin}/api/v1/:documents`, () =>
        HttpResponse.json({ items: [], total: 0 }),
      ),
      http.get(`${window.location.origin}/api/v1/:documents/filter-options`, () =>
        HttpResponse.json({ customers: [], cash_accounts: [] }),
      ),
    );
    renderApp(document.routes.list.to);

    const create = await screen.findByRole('link', { name: createLabels[document.type] });
    expect(create).toHaveAttribute('href', document.routes.create.to);
    expect(create).toHaveClass('ant-btn-primary');
  },
);
