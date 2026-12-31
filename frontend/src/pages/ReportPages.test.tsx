// What the reports share (#284): a title that stays, a failed load that offers Coba lagi,
// and no table claiming there is nothing where nothing was asked.
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, type RequestHandler } from 'msw';
import { describe, expect, it } from 'vitest';

import type { ProfitAndLossRow } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, signedInAs } from '../test/auth';
import { account, cash, idr } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { retryButton } from '../test/retryButton';
import { http, server } from '../test/server';
import { emptyVatReport, vatRow } from '../test/vat';

const text = messages.reports;
const aging = messages.receivablesAging;

const serverError = () => new Response(null, { status: 500 });

const options = http.get('/api/v1/reports/general-ledger/options', ({ response }) =>
  response(200).json({ accounts: [cash], cost_centers: [] }),
);

const statementRow: ProfitAndLossRow = {
  kind: 'SUBTOTAL',
  code: 'TOTAL',
  label: 'Total yang termuat',
  amount: '1000',
  comparative_amount: null,
  accounts: [],
};

interface Report {
  name: string;
  path: string;
  title: string;
  fails: RequestHandler;
  loads: RequestHandler;
  /** What shows once the report has loaded. */
  loaded: string;
}

const reports: Report[] = [
  {
    name: 'Laporan Laba Rugi',
    path: '/finance/profit-and-loss?date_from=2026-01-01&date_to=2026-03-31',
    title: text.profitAndLossTitle,
    fails: http.get('/api/v1/reports/profit-and-loss', ({ response }) =>
      response.untyped(serverError()),
    ),
    loads: http.get('/api/v1/reports/profit-and-loss', ({ response }) =>
      response(200).json({
        currency: idr,
        date_from: '2026-01-01',
        date_to: '2026-03-31',
        comparative: null,
        cost_center: null,
        has_unmapped: false,
        rows: [statementRow],
      }),
    ),
    loaded: statementRow.label,
  },
  {
    name: 'Neraca',
    path: '/finance/balance-sheet?as_of=2026-03-31',
    title: text.balanceSheetTitle,
    fails: http.get('/api/v1/reports/balance-sheet', ({ response }) =>
      response.untyped(serverError()),
    ),
    loads: http.get('/api/v1/reports/balance-sheet', ({ response }) =>
      response(200).json({
        currency: idr,
        as_of: '2026-03-31',
        comparative_as_of: null,
        fiscal_year_start: '2026-01-01',
        has_unmapped: false,
        rows: [statementRow],
      }),
    ),
    loaded: statementRow.label,
  },
  {
    name: 'Laporan Arus Kas',
    path: '/finance/cash-flow?date_from=2026-01-01&date_to=2026-03-31',
    title: text.cashFlowTitle,
    fails: http.get('/api/v1/reports/cash-flow', ({ response }) => response.untyped(serverError())),
    loads: http.get('/api/v1/reports/cash-flow', ({ response }) =>
      response(200).json({
        currency: idr,
        date_from: '2026-01-01',
        date_to: '2026-03-31',
        comparative: null,
        has_unmapped: false,
        rows: [{ ...statementRow, kind: 'SUBTOTAL' }],
      }),
    ),
    loaded: statementRow.label,
  },
  {
    name: 'Laporan PPN',
    path: '/finance/vat-report?period=2026-03',
    title: messages.vatReport.title,
    fails: http.get('/api/v1/reports/vat', ({ response }) => response.untyped(serverError())),
    loads: http.get('/api/v1/reports/vat', ({ response }) =>
      response(200).json({
        ...emptyVatReport,
        output: { rows: [vatRow], total_dpp: vatRow.dpp, total_ppn: vatRow.ppn },
      }),
    ),
    loaded: vatRow.document_number,
  },
  {
    name: 'Neraca Saldo',
    path: '/finance/trial-balance?date_from=2026-03-01&date_to=2026-03-31',
    title: text.trialBalanceTitle,
    fails: http.get('/api/v1/reports/trial-balance', ({ response }) =>
      response.untyped(serverError()),
    ),
    loads: http.get('/api/v1/reports/trial-balance', ({ response }) =>
      response(200).json({
        currency: idr,
        date_from: '2026-03-01',
        date_to: '2026-03-31',
        rows: [
          {
            account: account('1101', 'Kas'),
            opening_debit: '0',
            opening_credit: '0',
            debit: '1000',
            credit: '0',
            closing_debit: '1000',
            closing_credit: '0',
          },
        ],
        totals: {
          opening_debit: '0',
          opening_credit: '0',
          debit: '1000',
          credit: '1000',
          closing_debit: '1000',
          closing_credit: '1000',
        },
      }),
    ),
    loaded: text.refLabel('1101', 'Kas'),
  },
  {
    name: 'Buku Besar',
    path: `/finance/general-ledger?account_id=${cash.id}&date_from=2026-03-01&date_to=2026-03-31`,
    title: text.generalLedgerTitle,
    fails: http.get('/api/v1/reports/general-ledger', ({ response }) =>
      response.untyped(serverError()),
    ),
    loads: http.get('/api/v1/reports/general-ledger', ({ response }) =>
      response(200).json({
        account: cash,
        currency: idr,
        date_from: '2026-03-01',
        date_to: '2026-03-31',
        opening_balance: { amount: '0' },
        closing_balance: { amount: '1000', side: 'DEBIT' },
        total_debit: '1000',
        total_credit: '0',
        total: 1,
        items: [
          {
            entry_date: '2026-03-05',
            source_type: 'CLOSING_ENTRY',
            source_id: '0190f1d2-0000-7000-8000-00000000a009',
            source_number: 'CL/2026/0001',
            entry_kind: 'ORIGINAL',
            description: 'Baris yang termuat',
            side: 'DEBIT',
            amount: '1000',
            balance: { amount: '1000', side: 'DEBIT' },
          },
        ],
      }),
    ),
    loaded: 'Baris yang termuat',
  },
  {
    name: 'Umur Piutang',
    path: '/sales/receivables-aging?as_of=2026-03-31',
    title: aging.title,
    fails: http.get('/api/v1/reports/receivables-aging', ({ response }) =>
      response.untyped(serverError()),
    ),
    loads: http.get('/api/v1/reports/receivables-aging', ({ response }) =>
      response(200).json({
        currency: idr,
        as_of: '2026-03-31',
        customers: [],
        totals: {
          buckets: {
            current: '0',
            days_1_30: '0',
            days_31_60: '0',
            days_61_90: '0',
            over_90: '0',
            total: '0',
          },
          credit: '0',
          balance: '0',
        },
      }),
    ),
    loaded: aging.empty,
  },
  {
    name: 'Umur Utang',
    path: '/purchasing/payables-aging?as_of=2026-03-31',
    title: messages.payablesAging.title,
    fails: http.get('/api/v1/reports/payables-aging', ({ response }) =>
      response.untyped(serverError()),
    ),
    loads: http.get('/api/v1/reports/payables-aging', ({ response }) =>
      response(200).json({
        currency: idr,
        as_of: '2026-03-31',
        vendors: [],
        totals: {
          current: '0',
          days_1_30: '0',
          days_31_60: '0',
          days_61_90: '0',
          over_90: '0',
          total: '0',
        },
      }),
    ),
    loaded: messages.payablesAging.empty,
  },
];

describe.each(reports)('$name yang gagal dimuat', ({ path, title, fails, loads, loaded }) => {
  it('tetap berjudul, tidak menampilkan tabel, dan memuat lagi lewat Coba lagi', async () => {
    server.use(signedInAs(admin), options, fails);
    const user = userEvent.setup();
    renderApp(path);

    await screen.findByText(text.loadFailed);
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    // A table with nothing loaded would claim there is nothing to report.
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    server.use(loads);
    await user.click(retryButton());

    expect(await screen.findByText(loaded)).toBeInTheDocument();
    expect(screen.queryByText(text.loadFailed)).not.toBeInTheDocument();
  });
});

describe('laporan', () => {
  it('memuat lagi pilihan Akun Buku Besar yang gagal dimuat', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/reports/general-ledger/options', ({ response }) =>
        response.untyped(serverError()),
      ),
    );
    const user = userEvent.setup();
    renderApp('/finance/general-ledger');

    await screen.findByText(text.optionsFailed);
    // There is no Account to choose, so none is asked for.
    expect(screen.queryByText(text.chooseAccount)).not.toBeInTheDocument();
    server.use(options);
    await user.click(retryButton());

    expect(await screen.findByText(text.chooseAccount)).toBeInTheDocument();
    expect(screen.queryByText(text.optionsFailed)).not.toBeInTheDocument();
  });

  it('menyebut izin yang kurang tanpa Coba lagi bila pilihan filter ditolak', async () => {
    server.use(
      signedInAs(admin),
      ...reports.slice(0, 1).map(({ loads }) => loads),
      http.get('/api/v1/reports/general-ledger/options', ({ response }) =>
        response.untyped(new Response(null, { status: 403 })),
      ),
    );
    // Laba Rugi stays on screen without the choices; Buku Besar is refused as a whole page.
    renderApp('/finance/profit-and-loss');

    expect(await screen.findByText(messages.noPermission)).toBeInTheDocument();
    expect(await screen.findByText(statementRow.label)).toBeInTheDocument();
    expect(screen.queryByText(text.optionsFailed)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.retry })).not.toBeInTheDocument();
  });

  it('meminta memilih Akun Buku Besar selagi pilihannya masih dimuat', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/reports/general-ledger/options', async ({ response }) => {
        await delay('infinite');
        return response.untyped(serverError());
      }),
    );
    renderApp('/finance/general-ledger');

    expect(await screen.findByText(text.chooseAccount)).toBeInTheDocument();
  });

  it('tidak menyebut Neraca Saldo tanpa baris seimbang', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/reports/trial-balance', ({ response }) =>
        response(200).json({
          currency: idr,
          date_from: '2026-03-01',
          date_to: '2026-03-31',
          rows: [],
          totals: {
            opening_debit: '0',
            opening_credit: '0',
            debit: '0',
            credit: '0',
            closing_debit: '0',
            closing_credit: '0',
          },
        }),
      ),
    );
    renderApp('/finance/trial-balance?date_from=2026-03-01&date_to=2026-03-31');

    await screen.findByText(text.trialBalanceEmpty);
    expect(screen.queryByText(text.balanced)).not.toBeInTheDocument();
    expect(screen.queryByText(text.unbalanced)).not.toBeInTheDocument();
  });

  it.each([
    ['/finance/profit-and-loss', text.profitAndLossTitle],
    ['/finance/trial-balance', text.trialBalanceTitle],
    ['/print/finance/profit-and-loss', text.profitAndLossTitle],
    ['/print/finance/trial-balance', text.trialBalanceTitle],
  ])('tidak menampilkan tabel untuk rentang terbalik di %s', async (path, title) => {
    server.use(signedInAs(admin), options);
    renderApp(`${path}?date_from=2026-03-31&date_to=2026-03-01`);

    await screen.findByText(text.invalidRange);
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it.each([
    ['/finance/balance-sheet?as_of=2024-12-31', '/api/v1/reports/balance-sheet'],
    ['/sales/receivables-aging?as_of=2024-12-31', '/api/v1/reports/receivables-aging'],
    ['/purchasing/payables-aging?as_of=2024-12-31', '/api/v1/reports/payables-aging'],
  ] as const)('tidak menampilkan tabel bila tanggal di %s ditolak', async (path, endpoint) => {
    server.use(
      signedInAs(admin),
      http.get(endpoint, ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'as_of', message: 'tanggal ditolak' }],
        }),
      ),
    );
    renderApp(path);

    await screen.findByText('tanggal ditolak');
    await waitFor(() => {
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
    });
  });

  it('menjelaskan di Neraca Saldo sampai kapan saldo Pendapatan dan Beban terakumulasi', async () => {
    server.use(
      signedInAs(admin),
      ...reports.filter((r) => r.name === 'Neraca Saldo').map((r) => r.loads),
    );
    renderApp('/finance/trial-balance?date_from=2026-03-01&date_to=2026-03-31');

    expect(
      await screen.findByText(
        'Saldo Akun Pendapatan dan Beban terakumulasi sampai Tahun Fiskalnya ditutup.',
      ),
    ).toBeInTheDocument();
  });
});
