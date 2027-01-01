import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http as anyHttp, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { sourceDocuments } from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import { chooseQueue } from '../test/filters';
import { bcaRef, idr, kasKecilRef, mitra, noListSummary, sinar } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { server } from '../test/server';

// The lists of #530, which share the parameters and the screen of the lists of Faktur (#528): one
// test a list proves that its search, its sorting, its queues, and its foot are wired.
const list = messages.documentList;

/** One posted row with the fields of every list, so each reads the ones of its own. */
const row = {
  id: '0190f1d2-0000-7000-8000-00000000f530',
  draft_code: 'DRAFT-0530',
  number: 'DOK/2026/12/0530',
  status: 'POSTED',
  customer: sinar,
  vendor: mitra,
  cash_account: bcaRef,
  source_cash_account: bcaRef,
  destination_cash_account: kasKecilRef,
  sales_invoice: { id: '0190f1d2-0000-7000-8000-00000000f001', number: 'INV/2026/12/0001' },
  received_from: 'PT Penyetor',
  paid_to: 'PT Penerima',
  description: 'Penyusutan',
  document_date: '2026-12-10',
  journal_date: '2026-12-10',
  currency: idr,
  total: '100000',
  amount: '100000',
  net_total: '100000',
  cash_received: '100000',
  total_cash: '100000',
  total_settled: '100000',
  total_debit: '100000',
  total_credit: '100000',
  line_count: 1,
};

const summary = {
  ...noListSummary,
  queues: { all: 9, open: 3, overdue: 1, submitted: 2, no_tax_invoice: 0 },
  posted: { count: 7, total: '76300000', outstanding: '0' },
};

interface Wired {
  route: string;
  api: string;
  title: string;
  /** The heading of the column that sorts by the amount. */
  totalLabel: string;
  /** Absent for a list that adds nothing up at its foot. */
  posted?: (count: number) => string;
  /** Saldo Awal Piutang is owed, so it also has Belum lunas and Lewat jatuh tempo. */
  owed?: boolean;
}

const lists: Wired[] = [
  {
    route: '/sales/customer-payments',
    api: 'customer-payments',
    title: messages.customerPayments.title,
    totalLabel: messages.customerPayments.cashReceivedLabel,
    posted: messages.customerPayments.posted,
  },
  {
    route: '/sales/customer-refunds',
    api: 'customer-refunds',
    title: messages.customerRefunds.title,
    totalLabel: messages.customerRefunds.amountLabel,
    posted: messages.customerRefunds.posted,
  },
  {
    route: '/sales/credit-notes',
    api: 'credit-notes',
    title: messages.creditNotes.title,
    totalLabel: messages.creditNotes.totalLabel,
    posted: messages.creditNotes.posted,
  },
  {
    route: '/sales/opening-receivables',
    api: 'opening-receivables',
    title: messages.openingReceivables.title,
    totalLabel: messages.openingReceivables.totalLabel,
    posted: messages.openingReceivables.posted,
    owed: true,
  },
  {
    route: '/cash-bank/receipts',
    api: 'cash-receipts',
    title: messages.cashReceipts.title,
    totalLabel: messages.cashReceipts.netTotalLabel,
    posted: messages.cashReceipts.posted,
  },
  {
    route: '/cash-bank/disbursements',
    api: 'cash-disbursements',
    title: messages.cashDisbursements.title,
    totalLabel: messages.cashDisbursements.netTotalLabel,
    posted: messages.cashDisbursements.posted,
  },
  {
    route: '/cash-bank/transfers',
    api: 'cash-transfers',
    title: messages.cashTransfers.title,
    totalLabel: messages.cashTransfers.amountLabel,
    posted: messages.cashTransfers.posted,
  },
  {
    route: '/finance/manual-journals',
    api: 'manual-journals',
    title: messages.manualJournals.title,
    totalLabel: messages.manualJournals.totalDebitLabel,
  },
];

describe('Cari, urut, antrean, dan total di daftar lainnya', () => {
  it.each(lists)('terpasang di $title', async ({ route, api, title, totalLabel, posted, owed }) => {
    const queries: URLSearchParams[] = [];
    server.use(
      signedInAs(admin),
      anyHttp.get(`*/api/v1/${api}/filter-options`, () =>
        HttpResponse.json({ customers: [], cash_accounts: [] }),
      ),
      anyHttp.get(`*/api/v1/${api}`, ({ request }) => {
        queries.push(new URL(request.url).searchParams);
        return HttpResponse.json({ items: [row], total: 1, summary });
      }),
    );
    const user = userEvent.setup();
    renderApp(route);
    const last = () => Object.fromEntries(queries.at(-1) ?? []);

    await screen.findByRole('radio', { name: `${list.allQueue} 9` });
    expect(screen.getByRole('radio', { name: `${list.submittedQueue} 2` })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: `${list.openQueue} 3` }) !== null).toBe(
      owed === true,
    );
    expect(screen.queryByRole('radio', { name: `${list.overdueQueue} 1` }) !== null).toBe(
      owed === true,
    );
    if (posted === undefined) {
      expect(screen.queryByText(list.totals)).not.toBeInTheDocument();
    } else {
      expect(screen.getByText(posted(7)).parentElement).toHaveTextContent(
        `${list.totals} ${totalLabel} 76.300.000,00`,
      );
    }

    await chooseQueue(user, list.submittedQueue);
    await waitFor(() => {
      expect(last()).toEqual({ page: '1', page_size: '50', queue: 'SUBMITTED' });
    });
    await user.click(screen.getByRole('columnheader', { name: totalLabel }));
    await waitFor(() => {
      expect(last()).toMatchObject({ queue: 'SUBMITTED', sort: '-total' });
    });
    await user.type(screen.getByRole('searchbox', { name: list.searchLabel(title) }), 'sau');
    await waitFor(() => {
      expect(last()).toMatchObject({ search: 'sau', sort: '-total' });
    });
  });
});

// Beranda links every kind to this address, and a list that did not know the queue opened whole.
describe('Antrean Menunggu persetujuan di alamat daftar', () => {
  it.each(Object.values(sourceDocuments))(
    'diminta ke server di daftar $label',
    async ({ routes }) => {
      const asked: (string | null)[] = [];
      server.use(
        signedInAs(admin),
        anyHttp.get('*/api/v1/:list/filter-options', () =>
          HttpResponse.json({ customers: [], cash_accounts: [] }),
        ),
        anyHttp.get('*/api/v1/:list', ({ request }) => {
          const query = new URL(request.url).searchParams;
          // Only a page of the list: its filters may ask for other records.
          if (query.get('page_size') === '50') {
            asked.push(query.get('queue'));
          }
          return HttpResponse.json({
            items: [row],
            total: 1,
            summary: { ...summary, queues: { ...summary.queues, awaiting_approval: 4 } },
          });
        }),
      );
      renderApp(`${routes.list.to}?queue=AWAITING_APPROVAL`);

      expect(await screen.findByRole('radio', { name: `${list.approvalQueue} 4` })).toBeChecked();
      expect(asked.at(-1)).toBe('AWAITING_APPROVAL');
    },
  );
});

// The sums at the foot are of what is posted, which neither queue holds: under documents with a
// value they read as nothing (#710).
describe('Kaki antrean yang menunggu', () => {
  const nouns: Record<string, string> = {
    '/finance/manual-journals': 'jurnal',
    '/sales/invoices': 'faktur',
    '/sales/deposits': 'uang muka',
    '/sales/customer-payments': 'penerimaan',
    '/sales/credit-notes': 'nota kredit',
    '/sales/customer-refunds': 'pengembalian',
    '/sales/opening-receivables': 'saldo awal',
    '/purchasing/bills': 'tagihan',
    '/purchasing/deposits': 'uang muka',
    '/purchasing/payments': 'pembayaran',
    '/purchasing/opening-payables': 'saldo awal',
    '/cash-bank/disbursements': 'kas keluar',
    '/cash-bank/receipts': 'kas masuk',
    '/cash-bank/transfers': 'transfer',
  };
  // A status or filter that holds nothing posted, chosen in Saring or from Beranda, is no queue.
  const addresses = [
    ['queue=AWAITING_APPROVAL', 'menunggu persetujuan'],
    ['queue=SUBMITTED', 'menunggu Posting'],
    ['status=SUBMITTED', messages.documentStatus.SUBMITTED],
    ['status=DRAFT', messages.documentStatus.DRAFT],
    ['status=DRAFT&mine=true', messages.documentStatus.DRAFT],
    ['returned=true&mine=true', 'dikembalikan ke Draf'],
    ['status=VOIDED', messages.documentStatus.VOIDED],
  ] as const;

  it.each(Object.values(sourceDocuments))(
    'menyebut jumlah yang menunggu tanpa Total dan Sisa di daftar $label',
    async ({ routes }) => {
      server.use(
        signedInAs(admin),
        anyHttp.get('*/api/v1/:list/filter-options', () =>
          HttpResponse.json({ customers: [], cash_accounts: [] }),
        ),
        anyHttp.get('*/api/v1/:list', () =>
          HttpResponse.json({
            items: [row],
            total: 4,
            summary: {
              ...summary,
              queues: { ...summary.queues, awaiting_approval: 4 },
              posted: { count: 0, total: '0', outstanding: '0' },
            },
          }),
        ),
      );
      for (const [address, waiting] of addresses) {
        const { unmount } = renderApp(`${routes.list.to}?${address}`);
        const counted = `4 ${String(nouns[routes.list.to])} ${waiting}`;

        const said = await screen.findByText(counted, { selector: 'span' });

        const foot = said.parentElement?.parentElement;
        expect(foot).toHaveTextContent(`1–4 dari ${counted}`);
        expect(foot).not.toHaveTextContent('diposting');
        expect(foot).not.toHaveTextContent(list.totals);
        unmount();
      }
    },
  );
});
