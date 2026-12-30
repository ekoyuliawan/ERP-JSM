import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import type { CashFlow, CashFlowRow, Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import {
  admin,
  financialReportReader,
  ledgerAndReportReader,
  reportReader,
  signedInAs,
} from '../test/auth';
import { captureDownloads, xlsxResponse } from '../test/downloads';
import { account, idr, salaries } from '../test/fixtures';
import { menuEntry, openModule } from '../test/menu';
import { kopLines, linkSearch, pageRule } from '../test/print';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.reports;

const receivables = account('1201', 'Piutang Usaha');
const oldAsset = account('1999', 'Aset Lama');

function row(
  kind: CashFlowRow['kind'],
  code: string,
  label: string,
  amount: string | null,
  comparative: string | null,
  accounts: CashFlowRow['accounts'] = [],
): CashFlowRow {
  return { kind, code, label, amount, comparative_amount: comparative, accounts };
}

// Q1 2026 against Q1 2025, worked out by hand.
const quarter: CashFlow = {
  currency: idr,
  date_from: '2026-01-01',
  date_to: '2026-03-31',
  comparative: { date_from: '2025-01-01', date_to: '2025-03-31' },
  has_unmapped: true,
  rows: [
    row('HEADING', 'OPERATING', 'Arus Kas dari Aktivitas Operasi', null, null),
    row('LINE', 'FROM_CUSTOMERS', 'Penerimaan dari pelanggan', '9800000', '8000000', [
      { account: receivables, amount: '9800000', comparative_amount: '8000000' },
    ]),
    row('LINE', 'OPERATING_EXPENSES', 'Pembayaran beban usaha dan karyawan', '-1500000.5', '0', [
      { account: salaries, amount: '-1500000.5', comparative_amount: '0' },
    ]),
    row('SUBTOTAL', 'NET_OPERATING', 'Kas bersih dari aktivitas operasi', '8299999.5', '8000000'),
    row('UNMAPPED', 'UNMAPPED', 'Belum dipetakan', '-500000', '0', [
      { account: oldAsset, amount: '-500000', comparative_amount: '0' },
    ]),
    row('SUBTOTAL', 'NET_CHANGE', 'Kenaikan (penurunan) kas', '7799999.5', '8000000'),
    row('SUBTOTAL', 'OPENING_CASH', 'Saldo awal kas', '10000000', '2000000'),
    row('TOTAL', 'CLOSING_CASH', 'Saldo akhir kas', '17799999.5', '10000000'),
  ],
};

const q1 = 'date_from=2026-01-01&date_to=2026-03-31';

function serveCashFlow(report: CashFlow) {
  const queries: Record<string, string>[] = [];
  const handler = http.get('/api/v1/reports/cash-flow', ({ request, response }) => {
    queries.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
    return response(200).json(report);
  });
  return { handler, queries };
}

async function openCashFlowAs(me: Me, search = q1, report = quarter) {
  const served = serveCashFlow(report);
  server.use(signedInAs(me), served.handler);
  renderApp(`/finance/cash-flow?${search}`);
  await screen.findByText('Saldo akhir kas');
  return { user: userEvent.setup(), queries: served.queries };
}

/** The text of each cell in the row whose first cell reads label. */
function cells(label: string): string[] {
  const tr = screen.getByText(label).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${label}`);
  }
  return within(tr)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
}

describe('Laporan Arus Kas', () => {
  it('menampilkan aktivitas, kas keluar dalam kurung, dan saldo, dengan pembanding', async () => {
    const { queries } = await openCashFlowAs(financialReportReader, `${q1}&compare=true`);

    expect(queries.at(-1)).toEqual({
      date_from: '2026-01-01',
      date_to: '2026-03-31',
      compare: 'true',
    });
    expect(
      screen.getByRole('columnheader', { name: '1 Jan 2025 – 31 Mar 2025' }),
    ).toBeInTheDocument();
    // An open line is totalled under its Akun.
    expect(cells('Total Pembayaran beban usaha dan karyawan')).toEqual([
      'Total Pembayaran beban usaha dan karyawan',
      '(1.500.000,50)',
      '0,00',
    ]);
    expect(cells('Saldo awal kas')).toEqual(['Saldo awal kas', '10.000.000,00', '2.000.000,00']);
    expect(cells('Saldo akhir kas')).toEqual(['Saldo akhir kas', '17.799.999,50', '10.000.000,00']);
  });

  it('menyaring rentang tanggal dan pembanding, tanpa saringan Pusat Biaya', async () => {
    const { user, queries } = await openCashFlowAs(financialReportReader);

    await user.click(screen.getByRole('combobox', { name: text.compareLabel }));
    await user.click(await screen.findByTitle(text.lastYearRange));

    await waitFor(() => {
      expect(queries.at(-1)).toEqual({
        date_from: '2026-01-01',
        date_to: '2026-03-31',
        compare: 'true',
      });
    });
    expect(screen.queryByRole('combobox', { name: text.costCenterLabel })).not.toBeInTheDocument();
  });

  it('memulai rentang bawaan dari awal Tahun Fiskal berjalan sampai hari ini', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 1, 15, 10, 0));
    const { queries } = await openCashFlowAs(
      { ...financialReportReader, fiscal_year_start_month: 4 },
      '',
    );
    vi.useRealTimers();

    expect(queries.at(-1)).toEqual({ date_from: '2025-04-01', date_to: '2026-02-15' });
  });

  it('membuka satu baris untuk melihat Akun lawan yang menaut ke Buku Besar', async () => {
    const { user } = await openCashFlowAs(ledgerAndReportReader);
    const label = text.refLabel('1201', 'Piutang Usaha');

    await user.click(screen.getByRole('button', { name: 'Penerimaan dari pelanggan' }));
    expect(screen.queryByText(label)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Penerimaan dari pelanggan' }));

    const link = await screen.findByRole('link', { name: label });
    const href = new URL(link.getAttribute('href') ?? '', 'http://localhost');
    expect(href.pathname).toBe('/finance/general-ledger');
    expect(Object.fromEntries(href.searchParams.entries())).toEqual({
      account_id: receivables.id,
      date_from: '2026-01-01',
      date_to: '2026-03-31',
    });
  });

  it('memperingatkan kas yang belum dipetakan dan menaut ke Bagan Akun yang tersaring', async () => {
    await openCashFlowAs(admin);

    const warning = screen.getByRole('alert');
    expect(within(warning).getByText(text.cashFlowUnmappedWarning)).toBeInTheDocument();
    expect(within(warning).getByRole('link', { name: text.unmappedLink })).toHaveAttribute(
      'href',
      '/finance/accounts?unmapped=true',
    );
  });

  it('menampilkan rentang tanpa mutasi kas sebagai jumlah nol dan saldo yang sama', async () => {
    await openCashFlowAs(financialReportReader, q1, {
      ...quarter,
      comparative: null,
      has_unmapped: false,
      rows: [
        row('HEADING', 'OPERATING', 'Arus Kas dari Aktivitas Operasi', null, null),
        row('SUBTOTAL', 'NET_OPERATING', 'Kas bersih dari aktivitas operasi', '0', null),
        row('SUBTOTAL', 'OPENING_CASH', 'Saldo awal kas', '5000000', null),
        row('TOTAL', 'CLOSING_CASH', 'Saldo akhir kas', '5000000', null),
      ],
    });

    expect(cells('Kas bersih dari aktivitas operasi')).toEqual([
      'Kas bersih dari aktivitas operasi',
      '0,00',
    ]);
    expect(cells('Saldo akhir kas')).toEqual(['Saldo akhir kas', '5.000.000,00']);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('tidak meminta laporan bila tanggal akhir sebelum tanggal awal', async () => {
    const served = serveCashFlow(quarter);
    server.use(signedInAs(financialReportReader), served.handler);
    renderApp('/finance/cash-flow?date_from=2026-03-31&date_to=2026-01-01');

    expect(await screen.findByText(text.invalidRange)).toBeInTheDocument();
    expect(served.queries).toEqual([]);
  });

  it('berada di grup menu Laporan sesudah Neraca', async () => {
    await openCashFlowAs(admin);

    const panel = await openModule(userEvent.setup(), messages.nav.reports);
    const entries = within(panel)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(entries.slice(0, 3)).toEqual([
      messages.nav.profitAndLoss,
      messages.nav.balanceSheet,
      messages.nav.cashFlow,
    ]);
  });

  it('tidak tampil bagi User tanpa financial_report.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(reportReader));
    renderApp('/finance/cash-flow');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(await menuEntry(messages.nav.reports, messages.nav.cashFlow)).not.toBeInTheDocument();
  });

  it('mengunduh Laporan Arus Kas yang tampil, dengan pembanding, sebagai Excel', async () => {
    const exports: Record<string, string>[] = [];
    server.use(
      http.get('/api/v1/reports/cash-flow/export', ({ request, response }) => {
        exports.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
        return response.untyped(xlsxResponse('Laporan-Arus-Kas_2026-01-01_2026-03-31.xlsx'));
      }),
    );
    const saved = captureDownloads();
    const { user } = await openCashFlowAs(financialReportReader, `${q1}&compare=true`);

    await user.click(screen.getByRole('button', { name: text.exportExcel }));

    await waitFor(() => {
      expect(saved).toEqual(['Laporan-Arus-Kas_2026-01-01_2026-03-31.xlsx']);
    });
    expect(exports).toEqual([{ date_from: '2026-01-01', date_to: '2026-03-31', compare: 'true' }]);
  });

  it('mengatakan ekspor yang gagal dalam kotak pesan yang dibacakan', async () => {
    server.use(
      http.get('/api/v1/reports/cash-flow/export', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
    );
    const { user } = await openCashFlowAs(financialReportReader, q1);

    await user.click(screen.getByRole('button', { name: text.exportExcel }));

    expect(
      (await screen.findByText(messages.reports.exportFailed)).closest('[role="alert"]'),
    ).not.toBeNull();
  });
});

describe('Laporan Arus Kas tercetak', () => {
  it('dibuka dari tombol Cetak dengan rentang dan pembanding yang tampil', async () => {
    await openCashFlowAs(financialReportReader, `${q1}&compare=true`);

    expect(linkSearch(screen.getByRole('link', { name: text.print }))).toEqual({
      path: '/print/finance/cash-flow',
      date_from: '2026-01-01',
      date_to: '2026-03-31',
      compare: 'true',
    });
  });

  it('mencetak kop dan setiap baris beserta Akun lawannya, di A4 tegak', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 12, 9, 5));
    const served = serveCashFlow(quarter);
    server.use(signedInAs(financialReportReader), served.handler);
    renderApp(`/print/finance/cash-flow?${q1}&compare=true`);
    await screen.findByText('Saldo akhir kas');
    vi.useRealTimers();

    expect(kopLines().slice(2)).toEqual([
      'Laporan Arus Kas',
      '1 Januari 2026 s.d. 31 Maret 2026',
      '(Dinyatakan dalam Rupiah)',
      `Dicetak 12 Desember 2026 09:05 oleh ${financialReportReader.name}`,
    ]);
    expect(cells(text.refLabel('1201', 'Piutang Usaha'))).toEqual([
      text.refLabel('1201', 'Piutang Usaha'),
      '9.800.000,00',
      '8.000.000,00',
    ]);
    expect(cells('Saldo akhir kas')).toEqual(['Saldo akhir kas', '17.799.999,50', '10.000.000,00']);
    expect(pageRule()).toContain('size: A4 portrait');
    expect(
      screen.queryByRole('button', { name: 'Penerimaan dari pelanggan' }),
    ).not.toBeInTheDocument();
  });
});
