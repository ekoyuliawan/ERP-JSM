import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { BalanceSheet, BalanceSheetRow, Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, company, financialReportReader, reportReader, signedInAs } from '../test/auth';
import { account, cash, idr, retained } from '../test/fixtures';
import { menuEntry, openModule } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { captureDownloads, xlsxResponse } from '../test/downloads';
import { kopLines, linkSearch, pageRule } from '../test/print';
import { http, server } from '../test/server';

const text = messages.reports;

const loan = account('2501', 'Pinjaman Bank');

function row(
  kind: BalanceSheetRow['kind'],
  code: string,
  label: string,
  amount: string | null,
  comparative: string | null,
  accounts: BalanceSheetRow['accounts'] = [],
): BalanceSheetRow {
  return { kind, code, label, amount, comparative_amount: comparative, accounts };
}

// March 2027 against the end of 2026, worked out by hand: a loss so far this year.
const march: BalanceSheet = {
  currency: idr,
  as_of: '2027-03-31',
  fiscal_year_start: '2027-01-01',
  comparative_as_of: '2026-12-31',
  has_unmapped: false,
  rows: [
    row('HEADING', 'CURRENT_ASSET', 'Aset Lancar', null, null),
    row('REPORT_LINE', 'CASH_AND_CASH_EQUIVALENTS', 'Kas dan setara kas', '78000000', '80000000', [
      { account: cash, amount: '78000000', comparative_amount: '80000000' },
    ]),
    row('SUBTOTAL', 'TOTAL_CURRENT_ASSETS', 'Jumlah Aset Lancar', '78000000', '80000000'),
    row('TOTAL', 'TOTAL_ASSETS', 'Total Aset', '78000000', '80000000'),
    row('HEADING', 'NON_CURRENT_LIABILITY', 'Liabilitas Jangka Panjang', null, null),
    row('REPORT_LINE', 'LONG_TERM_LOANS', 'Pinjaman jangka panjang', '30000000', '30000000', [
      { account: loan, amount: '30000000', comparative_amount: '30000000' },
    ]),
    row(
      'SUBTOTAL',
      'TOTAL_NON_CURRENT_LIABILITIES',
      'Jumlah Liabilitas Jangka Panjang',
      '30000000',
      '30000000',
    ),
    row('HEADING', 'EQUITY', 'Ekuitas', null, null),
    row('REPORT_LINE', 'RETAINED_EARNINGS', 'Saldo laba', '50000000', '45000000', [
      { account: retained, amount: '50000000', comparative_amount: '45000000' },
    ]),
    row(
      'CURRENT_YEAR_PROFIT',
      'CURRENT_YEAR_PROFIT',
      'Laba Tahun Berjalan',
      '-2000000.5',
      '5000000',
    ),
    row('SUBTOTAL', 'TOTAL_EQUITY', 'Jumlah Ekuitas', '47999999.5', '50000000'),
    row(
      'TOTAL',
      'TOTAL_LIABILITIES_AND_EQUITY',
      'Total Liabilitas dan Ekuitas',
      '77999999.5',
      '80000000',
    ),
  ],
};

function serveBalanceSheet(report: BalanceSheet) {
  const queries: Record<string, string>[] = [];
  const handler = http.get('/api/v1/reports/balance-sheet', ({ request, response }) => {
    queries.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
    return response(200).json(report);
  });
  return { handler, queries };
}

// The books disagree with themselves: more Kredit Pelanggan per Customer than AR_TRADE holds.
const mismatch = {
  type: 'about:blank',
  title: 'Conflict',
  status: 409,
  code: 'RECEIVABLE_SUBLEDGER_MISMATCH',
  detail:
    'piutang per Pelanggan -200001 tidak sama dengan saldo Piutang Usaha -200000 per 2026-12-31',
  receivable_mismatch: {
    as_of: '2026-12-31',
    receivables: '-200001',
    ledger: '-200000',
    currency: idr,
  },
} as const;
const mismatchMessage =
  'Piutang per Pelanggan (200.001,00) tidak sama dengan saldo Piutang Usaha (200.000,00) per 31 Des 2026; Neraca tidak dapat disusun. Hubungi administrator.';
const refuseBalanceSheet = http.get('/api/v1/reports/balance-sheet', ({ response }) =>
  response(409).json(mismatch),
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

async function openBalanceSheetAs(me: Me, path: string, report = march) {
  const served = serveBalanceSheet(report);
  server.use(signedInAs(me), served.handler);
  const user = userEvent.setup();
  renderApp(path);
  await screen.findByText('Total Liabilitas dan Ekuitas');
  return { user, queries: served.queries };
}

const ledgerAndReportReader: Me = {
  ...reportReader,
  permissions: [...reportReader.permissions, 'financial_report.read'],
};

describe('Neraca', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('menyusun kelompok, Laba Tahun Berjalan, dan total dengan pembanding akhir tahun lalu', async () => {
    const { queries } = await openBalanceSheetAs(
      financialReportReader,
      '/finance/balance-sheet?as_of=2027-03-31&compare=true',
    );

    expect(queries.at(-1)).toEqual({ as_of: '2027-03-31', compare: 'true' });
    expect(screen.getByRole('columnheader', { name: '31 Mar 2027' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '31 Des 2026' })).toBeInTheDocument();
    expect(cells('Aset Lancar')).toEqual(['Aset Lancar', '', '']);
    expect(cells('Laba Tahun Berjalan')).toEqual([
      'Laba Tahun Berjalan',
      '(2.000.000,50)',
      '5.000.000,00',
    ]);
    expect(cells('Total Aset')).toEqual(['Total Aset', '78.000.000,00', '80.000.000,00']);
  });

  it('menyajikan Kredit pelanggan sebagai pos sistem di Liabilitas Jangka Pendek tanpa Akun untuk dibuka', async () => {
    const loansAt = march.rows.findIndex((r) => r.code === 'NON_CURRENT_LIABILITY');
    const withCredit: BalanceSheet = {
      ...march,
      rows: [
        ...march.rows.slice(0, loansAt),
        row('HEADING', 'CURRENT_LIABILITY', 'Liabilitas Jangka Pendek', null, null),
        row('CUSTOMER_CREDIT', 'CUSTOMER_CREDIT', 'Kredit pelanggan', '200000', '150000'),
        row(
          'SUBTOTAL',
          'TOTAL_CURRENT_LIABILITIES',
          'Jumlah Liabilitas Jangka Pendek',
          '200000',
          '150000',
        ),
        ...march.rows.slice(loansAt),
      ],
    };
    const { user } = await openBalanceSheetAs(
      financialReportReader,
      '/finance/balance-sheet?as_of=2027-03-31&compare=true',
      withCredit,
    );

    expect(cells('Kredit pelanggan')).toEqual(['Kredit pelanggan', '200.000,00', '150.000,00']);
    const labels = screen
      .getAllByRole('row')
      .map((tr) => within(tr).queryAllByRole('cell')[0]?.textContent);
    const heading = labels.indexOf('Liabilitas Jangka Pendek');
    // What the line holds is said under it, as Piutang Usaha here is more than the Buku Besar says.
    expect(labels.slice(heading, heading + 4)).toEqual([
      'Liabilitas Jangka Pendek',
      'Kredit pelanggan',
      messages.reports.customerCreditNote,
      'Jumlah Liabilitas Jangka Pendek',
    ]);
    // A system row has no Akun Detail to open.
    expect(screen.queryByRole('button', { name: 'Kredit pelanggan' })).not.toBeInTheDocument();
    await user.click(screen.getByText('Kredit pelanggan'));
    expect(cells('Jumlah Liabilitas Jangka Pendek')).toEqual([
      'Jumlah Liabilitas Jangka Pendek',
      '200.000,00',
      '150.000,00',
    ]);
  });

  it('tidak menerangkan Kredit pelanggan yang tidak bernilai', async () => {
    const zero: BalanceSheet = {
      ...march,
      rows: [
        row('CUSTOMER_CREDIT', 'CUSTOMER_CREDIT', 'Kredit pelanggan', '0', '0'),
        ...march.rows,
      ],
    };
    await openBalanceSheetAs(
      financialReportReader,
      '/finance/balance-sheet?as_of=2027-03-31&compare=true',
      zero,
    );

    expect(screen.getByText('Kredit pelanggan')).toBeInTheDocument();
    expect(screen.queryByText(messages.reports.customerCreditNote)).not.toBeInTheDocument();
  });

  it('menerangkan Kredit pelanggan di Bantuan dengan kalimat yang sama', async () => {
    const { user } = await openBalanceSheetAs(
      financialReportReader,
      '/finance/balance-sheet?as_of=2027-03-31',
    );

    await user.click(screen.getByRole('button', { name: messages.help.title }));

    expect(await screen.findByText(messages.reports.customerCreditNote)).toBeInTheDocument();
  });

  it('menautkan Akun ke Buku Besar dari awal Tahun Fiskal sampai tanggal Neraca', async () => {
    const { user } = await openBalanceSheetAs(
      ledgerAndReportReader,
      '/finance/balance-sheet?as_of=2027-03-31',
    );

    const line = screen.getByRole('button', { name: 'Pinjaman jangka panjang' });
    await user.click(line);
    expect(screen.queryByText(text.refLabel('2501', 'Pinjaman Bank'))).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Pinjaman jangka panjang' }));

    const link = await screen.findByRole('link', { name: text.refLabel('2501', 'Pinjaman Bank') });
    const href = new URL(link.getAttribute('href') ?? '', 'http://localhost');
    expect(href.pathname).toBe('/finance/general-ledger');
    expect(Object.fromEntries(href.searchParams.entries())).toEqual({
      account_id: loan.id,
      date_from: '2027-01-01',
      date_to: '2027-03-31',
    });
  });

  it('memperingatkan Akun yang belum dipetakan', async () => {
    await openBalanceSheetAs(admin, '/finance/balance-sheet?as_of=2027-03-31', {
      ...march,
      has_unmapped: true,
    });

    const warning = screen.getByRole('alert');
    expect(within(warning).getByText(text.balanceSheetUnmappedWarning)).toBeInTheDocument();
    expect(within(warning).getByRole('link', { name: text.unmappedLink })).toHaveAttribute(
      'href',
      '/finance/accounts?unmapped=true',
    );
  });

  it('menunjukkan jalan ke Pemetaan Akun bila Akun Laba Ditahan belum ditunjuk', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/reports/balance-sheet', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'ACCOUNT_MAPPING_MISSING',
          detail: 'Pemetaan Akun RETAINED_EARNINGS belum ditunjuk',
        }),
      ),
    );
    renderApp('/finance/balance-sheet?as_of=2027-03-31');

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(text.retainedEarningsUnmapped)).toBeInTheDocument();
    const link = within(alert).getByRole('link', { name: text.accountMappingsLink });
    expect(link).toHaveAttribute('href', '/finance/account-mappings');
  });

  it('menjelaskan selisih piutang per Pelanggan dengan saldo Piutang Usaha', async () => {
    server.use(signedInAs(admin), refuseBalanceSheet);
    renderApp('/finance/balance-sheet?as_of=2027-03-31&compare=true');

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(mismatchMessage)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: text.exportExcel })).toBeDisabled();
  });

  it('tidak menampilkan angka yang sudah dimuat bila selisih ditemukan saat dimuat ulang', async () => {
    const { user } = await openBalanceSheetAs(admin, '/finance/balance-sheet?as_of=2027-03-31');
    server.use(refuseBalanceSheet);
    const compare = screen.getByRole('combobox', { name: text.compareLabel });
    await user.click(compare);
    await user.click(await screen.findByTitle(text.previousYearEnd));
    await screen.findByText(mismatchMessage);

    // Back to the report already loaded: it is asked for again and refused.
    await user.click(compare);
    await user.click(await screen.findByTitle(text.notCompared));

    await waitFor(() => {
      expect(screen.getByText(mismatchMessage)).toBeInTheDocument();
      expect(screen.queryByText('Total Aset')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: text.exportExcel })).toBeDisabled();
  });

  it('menjelaskan selisih yang baru ditemukan saat mengekspor', async () => {
    server.use(
      http.get('/api/v1/reports/balance-sheet/export', ({ response }) =>
        response(409).json(mismatch),
      ),
    );
    const { user } = await openBalanceSheetAs(admin, '/finance/balance-sheet?as_of=2027-03-31');

    await user.click(screen.getByRole('button', { name: text.exportExcel }));

    expect(await screen.findByText(text.exportRejected(mismatchMessage))).toBeInTheDocument();
  });

  it('menampilkan penolakan tanggal di luar Tahun Fiskal pada field tanggal', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/reports/balance-sheet', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'as_of', message: 'tidak berada di Tahun Fiskal mana pun' }],
        }),
      ),
    );
    renderApp('/finance/balance-sheet?as_of=2024-12-31');

    expect(await screen.findByText('tidak berada di Tahun Fiskal mana pun')).toBeInTheDocument();
    expect(screen.getByLabelText(text.asOfLabel)).toHaveAttribute('aria-invalid', 'true');
  });

  it('memakai hari ini sebagai tanggal bawaan', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 2, 31, 10, 0));
    const { queries } = await openBalanceSheetAs(financialReportReader, '/finance/balance-sheet');

    expect(queries.at(-1)).toEqual({ as_of: '2027-03-31' });
  });

  it('berada di grup menu Laporan setelah Laporan Laba Rugi', async () => {
    await openBalanceSheetAs(admin, '/finance/balance-sheet?as_of=2027-03-31');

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
    renderApp('/finance/balance-sheet');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.reports, messages.nav.balanceSheet),
    ).not.toBeInTheDocument();
  });

  it('mengunduh Neraca yang tampil, dengan pembanding, sebagai Excel', async () => {
    const exports: Record<string, string>[] = [];
    server.use(
      http.get('/api/v1/reports/balance-sheet/export', ({ request, response }) => {
        exports.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
        return response.untyped(xlsxResponse('Neraca_2027-03-31.xlsx'));
      }),
    );
    const saved = captureDownloads();
    const { user } = await openBalanceSheetAs(
      financialReportReader,
      '/finance/balance-sheet?as_of=2027-03-31&compare=true',
    );

    await user.click(screen.getByRole('button', { name: messages.reports.exportExcel }));

    await waitFor(() => {
      expect(saved).toEqual(['Neraca_2027-03-31.xlsx']);
    });
    expect(exports).toEqual([{ as_of: '2027-03-31', compare: 'true' }]);
  });
});

describe('Neraca tercetak', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('dibuka dari tombol Cetak dengan tanggal dan pembanding yang tampil', async () => {
    await openBalanceSheetAs(
      financialReportReader,
      '/finance/balance-sheet?as_of=2027-03-31&compare=true',
    );

    expect(linkSearch(screen.getByRole('link', { name: text.print }))).toEqual({
      path: '/print/finance/balance-sheet',
      as_of: '2027-03-31',
      compare: 'true',
    });
  });

  it('mencetak penjelasan selisih piutang, bukan angka', async () => {
    server.use(signedInAs(financialReportReader), refuseBalanceSheet);
    renderApp('/print/finance/balance-sheet?as_of=2027-03-31&compare=true');

    expect(await screen.findByText(mismatchMessage)).toBeInTheDocument();
    expect(screen.queryByText('Total Aset')).not.toBeInTheDocument();
  });

  it('mencetak kop per tanggal, kelompok, dan total di A4 tegak', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 3, 2, 14, 30));
    server.use(signedInAs(financialReportReader), serveBalanceSheet(march).handler);
    renderApp('/print/finance/balance-sheet?as_of=2027-03-31&compare=true');
    await screen.findByText('Total Liabilitas dan Ekuitas');

    expect(kopLines()).toEqual([
      company.legal_name,
      `NPWP ${company.npwp}`,
      'Neraca',
      'Per 31 Maret 2027',
      '(Dinyatakan dalam Rupiah)',
      `Dicetak 2 April 2027 14:30 oleh ${financialReportReader.name}`,
    ]);
    expect(cells(text.refLabel('1101', 'Kas'))).toEqual([
      text.refLabel('1101', 'Kas'),
      '78.000.000,00',
      '80.000.000,00',
    ]);
    expect(cells('Total Aset')).toEqual(['Total Aset', '78.000.000,00', '80.000.000,00']);
    expect(pageRule()).toContain('size: A4 portrait');
  });
});
