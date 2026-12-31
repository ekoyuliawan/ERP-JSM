import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProfitAndLoss, ProfitAndLossRow } from '../lib/api/client';
import { messages } from '../lib/messages';
import {
  admin,
  company,
  financialReportReader,
  ledgerAndReportReader,
  reportReader,
  signedInAs,
} from '../test/auth';
import { account, idr, revenue, salaries } from '../test/fixtures';
import { menuEntry, openModule } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { captureDownloads, xlsxResponse } from '../test/downloads';
import { kopLines, linkSearch, pageRule } from '../test/print';
import { http, server } from '../test/server';

const text = messages.reports;

const oldRevenue = account('4999', 'Pendapatan Lama');

function subtotal(code: string, label: string, amount: string, comparative: string | null) {
  return {
    kind: 'SUBTOTAL',
    code,
    label,
    amount,
    comparative_amount: comparative,
    accounts: [],
  } satisfies ProfitAndLossRow;
}

// Q1 2026 against Q1 2025, worked out by hand: Gaji outgrew Pendapatan into a loss.
const quarter: ProfitAndLoss = {
  currency: idr,
  date_from: '2026-01-01',
  date_to: '2026-03-31',
  comparative: { date_from: '2025-01-01', date_to: '2025-03-31' },
  cost_center: null,
  has_unmapped: true,
  rows: [
    {
      kind: 'REPORT_LINE',
      code: 'REVENUE',
      label: 'Pendapatan',
      amount: '2000000',
      comparative_amount: '8000000',
      accounts: [{ account: revenue, amount: '2000000', comparative_amount: '8000000' }],
    },
    subtotal('GROSS_PROFIT', 'Laba (Rugi) Bruto', '2000000', '8000000'),
    {
      kind: 'REPORT_LINE',
      code: 'GENERAL_AND_ADMINISTRATIVE_EXPENSES',
      label: 'Beban umum dan administrasi',
      amount: '2450000.5',
      comparative_amount: '3000000',
      accounts: [{ account: salaries, amount: '2450000.5', comparative_amount: '3000000' }],
    },
    subtotal('OPERATING_PROFIT', 'Laba (Rugi) Usaha', '-450000.5', '5000000'),
    {
      kind: 'UNMAPPED',
      code: 'UNMAPPED_REVENUE',
      label: 'Pendapatan belum dipetakan',
      amount: '300000',
      comparative_amount: '0',
      accounts: [{ account: oldRevenue, amount: '300000', comparative_amount: '0' }],
    },
    subtotal('PROFIT_BEFORE_TAX', 'Laba (Rugi) Sebelum Pajak', '-150000.5', '5000000'),
    subtotal('NET_PROFIT', 'Laba (Rugi) Bersih', '-150000.5', '5000000'),
  ],
};

function serveProfitAndLoss(report: ProfitAndLoss) {
  const queries: Record<string, string>[] = [];
  const handler = http.get('/api/v1/reports/profit-and-loss', ({ request, response }) => {
    queries.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
    return response(200).json(report);
  });
  return { handler, queries };
}

const bpo = {
  id: '0190f1d2-0000-7000-8000-00000000c001',
  code: 'BPO',
  name: 'Business Process Outsourcing',
};

const serveOptions = http.get('/api/v1/reports/general-ledger/options', ({ response }) =>
  response(200).json({ accounts: [], cost_centers: [bpo] }),
);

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

/** The amounts of a row that is compared: its own figure and last year's. */
function figures(label: string): string[] {
  const [, amount = '', , comparative = ''] = cells(label);
  return [amount, comparative];
}

async function openReportAs(
  me = financialReportReader,
  path = '/finance/profit-and-loss',
  report = quarter,
) {
  const served = serveProfitAndLoss(report);
  server.use(signedInAs(me), served.handler, serveOptions);
  const user = userEvent.setup();
  renderApp(path);
  await screen.findByText('Laba (Rugi) Bersih');
  return { user, queries: served.queries };
}

const q1 = '/finance/profit-and-loss?date_from=2026-01-01&date_to=2026-03-31';

describe('Laporan Laba Rugi', () => {
  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('menyusun Pos dan subtotal dengan pembanding tahun lalu, rugi dalam kurung', async () => {
    const { queries } = await openReportAs(financialReportReader, `${q1}&compare=true`);

    expect(queries.at(-1)).toEqual({
      date_from: '2026-01-01',
      date_to: '2026-03-31',
      compare: 'true',
    });
    expect(
      screen.getByRole('columnheader', { name: '1 Jan 2026 – 31 Mar 2026' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: '1 Jan 2025 – 31 Mar 2025' }),
    ).toBeInTheDocument();
    // An open line is totalled under its Akun; the share and the change stand beside.
    expect(figures('Total Pendapatan')).toEqual(['2.000.000,00', '8.000.000,00']);
    expect(figures('Laba (Rugi) Usaha')).toEqual(['(450.000,50)', '5.000.000,00']);
    expect(figures('Laba (Rugi) Bersih')).toEqual(['(150.000,50)', '5.000.000,00']);
  });

  it('menghitung persen terhadap Pendapatan, Selisih, dan Perubahan bila dibandingkan', async () => {
    await openReportAs(financialReportReader, `${q1}&compare=true`);

    expect(screen.getAllByRole('columnheader').map((head) => head.textContent)).toEqual([
      text.accountLabel,
      '1 Jan 2026 – 31 Mar 2026',
      text.revenueShare,
      '1 Jan 2025 – 31 Mar 2025',
      text.difference,
      text.change,
    ]);
    expect(cells('Total Pendapatan').slice(1)).toEqual([
      '2.000.000,00',
      '100,0%',
      '8.000.000,00',
      '(6.000.000,00)',
      '−75,0%',
    ]);
    expect(cells(text.refLabel('6101', 'Beban Gaji')).slice(1)).toEqual([
      '2.450.000,50',
      '122,5%',
      '3.000.000,00',
      '(549.999,50)',
      '−18,3%',
    ]);
    // Nothing to compare with is no percentage.
    expect(cells('Total Pendapatan belum dipetakan').slice(2)).toEqual([
      '15,0%',
      '0,00',
      '300.000,00',
      text.noValue,
    ]);
  });

  it('menghitung perubahan terhadap pembanding rugi ke arah yang benar, tanpa persen bila Pendapatan nol', async () => {
    await openReportAs(financialReportReader, `${q1}&compare=true`, {
      ...quarter,
      has_unmapped: false,
      rows: [subtotal('NET_PROFIT', 'Laba (Rugi) Bersih', '100', '-400')],
    });

    expect(cells('Laba (Rugi) Bersih')).toEqual([
      'Laba (Rugi) Bersih',
      '100,00',
      text.noValue,
      '(400,00)',
      '500,00',
      '+125,0%',
    ]);
  });

  it('menyisakan kosong Selisih dan Perubahan bila Pos tidak punya angka pembanding', async () => {
    await openReportAs(financialReportReader, `${q1}&compare=true`, {
      ...quarter,
      has_unmapped: false,
      rows: [subtotal('NET_PROFIT', 'Laba (Rugi) Bersih', '100', null)],
    });

    expect(cells('Laba (Rugi) Bersih').slice(3)).toEqual(['', '', '']);
  });

  it('menyembunyikan baris Akun atas pilihan User, dan mengingatnya', async () => {
    const { user } = await openReportAs(ledgerAndReportReader, q1);
    const shown = screen.getByRole('checkbox', { name: text.showAccounts });
    expect(shown).toBeChecked();
    expect(screen.getByRole('link', { name: text.refLabel('6101', 'Beban Gaji') })).toBeVisible();

    await user.click(shown);

    expect(
      screen.queryByRole('link', { name: text.refLabel('6101', 'Beban Gaji') }),
    ).not.toBeInTheDocument();
    // The Report Line then carries its own figure.
    expect(cells('Beban umum dan administrasi')[1]).toBe('2.450.000,50');

    cleanup();
    await openReportAs(ledgerAndReportReader, q1);
    expect(screen.getByRole('checkbox', { name: text.showAccounts })).not.toBeChecked();
    expect(
      screen.queryByRole('link', { name: text.refLabel('6101', 'Beban Gaji') }),
    ).not.toBeInTheDocument();
  });

  it('membuka Pos untuk melihat Akun yang menaut ke Buku Besar dengan rentang yang sama', async () => {
    const { user } = await openReportAs(ledgerAndReportReader, q1);

    await user.click(screen.getByRole('button', { name: 'Beban umum dan administrasi' }));
    expect(screen.queryByText(text.refLabel('6101', 'Beban Gaji'))).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Beban umum dan administrasi' }));

    const link = await screen.findByRole('link', { name: text.refLabel('6101', 'Beban Gaji') });
    const href = new URL(link.getAttribute('href') ?? '', 'http://localhost');
    expect(href.pathname).toBe('/finance/general-ledger');
    expect(Object.fromEntries(href.searchParams.entries())).toEqual({
      account_id: salaries.id,
      date_from: '2026-01-01',
      date_to: '2026-03-31',
    });
  });

  it('memperingatkan Akun yang belum dipetakan dan menaut ke Bagan Akun yang tersaring', async () => {
    await openReportAs(admin, q1);

    const warning = screen.getByRole('alert');
    expect(within(warning).getByText(text.unmappedWarning)).toBeInTheDocument();
    const link = within(warning).getByRole('link', { name: text.unmappedLink });
    expect(link).toHaveAttribute('href', '/finance/accounts?unmapped=true');
  });

  it('menyaring per Pusat Biaya', async () => {
    const { user, queries } = await openReportAs(financialReportReader, q1);

    await user.click(screen.getByRole('combobox', { name: text.costCenterLabel }));
    await user.click(
      await screen.findByTitle(text.refLabel('BPO', 'Business Process Outsourcing')),
    );

    await waitFor(() => {
      expect(queries.at(-1)).toEqual({
        date_from: '2026-01-01',
        date_to: '2026-03-31',
        cost_center_id: bpo.id,
      });
    });
  });

  it('memulai rentang bawaan dari awal Tahun Fiskal berjalan sampai hari ini', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 1, 15, 10, 0));
    const { queries } = await openReportAs({
      ...financialReportReader,
      fiscal_year_start_month: 4,
    });

    expect(queries.at(-1)).toEqual({ date_from: '2025-04-01', date_to: '2026-02-15' });
  });

  it('berada di grup menu Laporan bersama Neraca, Neraca Saldo, dan Buku Besar', async () => {
    await openReportAs(admin, q1);

    // A menu group is its title followed by its entries, in one list item.
    const panel = await openModule(userEvent.setup(), messages.nav.reports);
    expect(
      within(panel)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      messages.nav.profitAndLoss,
      messages.nav.balanceSheet,
      messages.nav.cashFlow,
      messages.nav.generalLedger,
      messages.nav.trialBalance,
      messages.nav.receivablesAging,
      messages.nav.payablesAging,
      messages.nav.vatReport,
    ]);
  });

  it('tidak tampil bagi User tanpa financial_report.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(reportReader));
    renderApp('/finance/profit-and-loss');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.reports, messages.nav.profitAndLoss),
    ).not.toBeInTheDocument();
  });

  it('mengunduh Laporan Laba Rugi yang tampil, dengan pembanding dan Pusat Biaya, sebagai Excel', async () => {
    const exports: Record<string, string>[] = [];
    server.use(
      http.get('/api/v1/reports/profit-and-loss/export', ({ request, response }) => {
        exports.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
        return response.untyped(xlsxResponse('Laporan-Laba-Rugi_2026-01-01_2026-03-31.xlsx'));
      }),
    );
    const saved = captureDownloads();
    const { user } = await openReportAs(
      financialReportReader,
      `${q1}&compare=true&cost_center_id=${bpo.id}`,
    );

    await user.click(screen.getByRole('button', { name: text.exportExcel }));

    await waitFor(() => {
      expect(saved).toEqual(['Laporan-Laba-Rugi_2026-01-01_2026-03-31.xlsx']);
    });
    expect(exports).toEqual([
      { date_from: '2026-01-01', date_to: '2026-03-31', cost_center_id: bpo.id, compare: 'true' },
    ]);
  });
});

describe('Laporan Laba Rugi tercetak', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('dibuka dari tombol Cetak dengan rentang, pembanding, dan Pusat Biaya yang tampil', async () => {
    await openReportAs(financialReportReader, `${q1}&compare=true&cost_center_id=${bpo.id}`);

    expect(linkSearch(screen.getByRole('link', { name: text.print }))).toEqual({
      path: '/print/finance/profit-and-loss',
      date_from: '2026-01-01',
      date_to: '2026-03-31',
      cost_center_id: bpo.id,
      compare: 'true',
    });
  });

  it('mencetak kop dengan Pusat Biaya, Pos beserta Akunnya, di A4 rebah bila dibandingkan', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 12, 9, 5));
    const served = serveProfitAndLoss({ ...quarter, cost_center: bpo });
    server.use(signedInAs(financialReportReader), served.handler, serveOptions);
    renderApp(
      `/print/finance/profit-and-loss?date_from=2026-01-01&date_to=2026-03-31&compare=true&cost_center_id=${bpo.id}`,
    );
    await screen.findByText('Laba (Rugi) Bersih');

    expect(served.queries.at(-1)).toEqual({
      date_from: '2026-01-01',
      date_to: '2026-03-31',
      cost_center_id: bpo.id,
      compare: 'true',
    });
    expect(kopLines()).toEqual([
      company.legal_name,
      `NPWP ${company.npwp}`,
      'Laporan Laba Rugi',
      '1 Januari 2026 s.d. 31 Maret 2026',
      '(Dinyatakan dalam Rupiah)',
      'Pusat Biaya BPO — Business Process Outsourcing',
      `Dicetak 12 Desember 2026 09:05 oleh ${financialReportReader.name}`,
    ]);
    // Paper carries the columns of the screen: the share of Pendapatan and the change too.
    expect(screen.getAllByRole('columnheader').map((head) => head.textContent)).toEqual([
      text.descriptionLabel,
      '1 Jan 2026 – 31 Mar 2026',
      text.revenueShare,
      '1 Jan 2025 – 31 Mar 2025',
      text.difference,
      text.change,
    ]);
    // Every Report Line is printed open, its Accounts under it.
    expect(cells(text.refLabel('6101', 'Beban Gaji'))).toEqual([
      text.refLabel('6101', 'Beban Gaji'),
      '2.450.000,50',
      '122,5%',
      '3.000.000,00',
      '(549.999,50)',
      '−18,3%',
    ]);
    expect(cells('Laba (Rugi) Bersih')).toEqual([
      'Laba (Rugi) Bersih',
      '(150.000,50)',
      '−7,5%',
      '5.000.000,00',
      '(5.150.000,50)',
      '−103,0%',
    ]);
    expect(pageRule()).toContain('size: A4 landscape');
    expect(
      screen.queryByRole('button', { name: 'Beban umum dan administrasi' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(messages.appName)).not.toBeInTheDocument();
  });

  it('mencetak di A4 tegak tanpa pembanding, dengan % Pendapatan', async () => {
    server.use(
      signedInAs(financialReportReader),
      serveProfitAndLoss({ ...quarter, comparative: null }).handler,
      serveOptions,
    );
    renderApp('/print/finance/profit-and-loss?date_from=2026-01-01&date_to=2026-03-31');
    await screen.findByText('Laba (Rugi) Bersih');

    expect(screen.getAllByRole('columnheader').map((head) => head.textContent)).toEqual([
      text.descriptionLabel,
      '1 Jan 2026 – 31 Mar 2026',
      text.revenueShare,
    ]);
    expect(pageRule()).toContain('size: A4 portrait');
  });
});
