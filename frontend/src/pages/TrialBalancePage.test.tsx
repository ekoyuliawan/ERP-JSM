import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { TrialBalance, TrialBalanceRow } from '../lib/api/client';
import { messages } from '../lib/messages';
import { company, permissionDenied, reportReader, signedInAs, warehouseStaff } from '../test/auth';
import { account, idr } from '../test/fixtures';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { captureDownloads, xlsxResponse } from '../test/downloads';
import { kopLines, linkSearch, pageRule } from '../test/print';
import { http, server } from '../test/server';

const text = messages.reports;

function trialBalanceRow(
  code: string,
  name: string,
  amounts: Omit<TrialBalanceRow, 'account'>,
): TrialBalanceRow {
  return { account: account(code, name), ...amounts };
}

// March 2026, worked out by hand: opening Kas 12.500.000,50 against Ekuitas and Pendapatan,
// then Gaji and Sewa paid from Kas.
const march: TrialBalance = {
  currency: idr,
  date_from: '2026-03-01',
  date_to: '2026-03-31',
  rows: [
    trialBalanceRow('1101', 'Kas', {
      opening_debit: '12500000.5',
      opening_credit: '0',
      debit: '0',
      credit: '4000000',
      closing_debit: '8500000.5',
      closing_credit: '0',
    }),
    trialBalanceRow('3101', 'Ekuitas Saldo Awal', {
      opening_debit: '0',
      opening_credit: '10000000',
      debit: '0',
      credit: '0',
      closing_debit: '0',
      closing_credit: '10000000',
    }),
    trialBalanceRow('6101', 'Beban Gaji', {
      opening_debit: '0',
      opening_credit: '0',
      debit: '3000000',
      credit: '0',
      closing_debit: '3000000',
      closing_credit: '0',
    }),
  ],
  totals: {
    opening_debit: '12500000.5',
    opening_credit: '10000000',
    debit: '3000000',
    credit: '4000000',
    closing_debit: '11500000.5',
    closing_credit: '10000000',
  },
};

function serveTrialBalance(report: TrialBalance) {
  const queries: Record<string, string>[] = [];
  const handler = http.get('/api/v1/reports/trial-balance', ({ request, response }) => {
    queries.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
    return response(200).json(report);
  });
  return { handler, queries };
}

/** The text of each cell in the row of the Account labelled code — name. */
function cells(code: string, name: string): string[] {
  const tr = screen.getByText(text.refLabel(code, name)).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return within(tr)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
}

describe('Neraca Saldo', () => {
  it('menampilkan saldo awal, mutasi, dan saldo akhir per Akun di menu Keuangan', async () => {
    const report = serveTrialBalance(march);
    server.use(signedInAs(reportReader), report.handler);
    renderApp('/finance/trial-balance?date_from=2026-03-01&date_to=2026-03-31');

    await screen.findByText(text.refLabel('1101', 'Kas'));
    expect(await menuEntry(messages.nav.reports, messages.nav.trialBalance)).toBeInTheDocument();
    expect(report.queries.at(-1)).toEqual({ date_from: '2026-03-01', date_to: '2026-03-31' });
    // A zero sits blank, so each balance stands in its own column.
    expect(cells('1101', 'Kas')).toEqual([
      '1101 — Kas',
      '12.500.000,50',
      '',
      '',
      '4.000.000,00',
      '8.500.000,50',
      '',
    ]);
    expect(cells('3101', 'Ekuitas Saldo Awal')).toEqual([
      '3101 — Ekuitas Saldo Awal',
      '',
      '10.000.000,00',
      '',
      '',
      '',
      '10.000.000,00',
    ]);
    expect(screen.getByText(text.cumulativeNote)).toBeInTheDocument();
    // Each Account opens its Buku Besar of the same range.
    const link = screen.getByRole('link', { name: text.refLabel('1101', 'Kas') });
    const at = new URL(link.getAttribute('href') ?? '', window.location.origin);
    expect(at.pathname).toBe('/finance/general-ledger');
    expect(Object.fromEntries(at.searchParams.entries())).toMatchObject({
      account_id: march.rows[0]?.account.id,
      date_from: '2026-03-01',
      date_to: '2026-03-31',
    });
  });

  it('mengunduh Neraca Saldo rentang yang tampil sebagai Excel', async () => {
    const exports: Record<string, string>[] = [];
    server.use(
      signedInAs(reportReader),
      serveTrialBalance(march).handler,
      http.get('/api/v1/reports/trial-balance/export', ({ request, response }) => {
        exports.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
        return response.untyped(xlsxResponse('Neraca-Saldo_2026-03-01_2026-03-31.xlsx'));
      }),
    );
    const saved = captureDownloads();
    const user = userEvent.setup();
    renderApp('/finance/trial-balance?date_from=2026-03-01&date_to=2026-03-31');
    await screen.findByText(text.refLabel('1101', 'Kas'));

    await user.click(screen.getByRole('button', { name: text.exportExcel }));

    await waitFor(() => {
      expect(saved).toEqual(['Neraca-Saldo_2026-03-01_2026-03-31.xlsx']);
    });
    expect(exports).toEqual([{ date_from: '2026-03-01', date_to: '2026-03-31' }]);
  });

  it('memberi tahu bila ekspor Excel gagal', async () => {
    server.use(
      signedInAs(reportReader),
      serveTrialBalance(march).handler,
      http.get('/api/v1/reports/trial-balance/export', ({ response }) =>
        response.untyped(new Response(null, { status: 500 })),
      ),
    );
    const saved = captureDownloads();
    const user = userEvent.setup();
    renderApp('/finance/trial-balance?date_from=2026-03-01&date_to=2026-03-31');
    await screen.findByText(text.refLabel('1101', 'Kas'));

    await user.click(screen.getByRole('button', { name: text.exportExcel }));

    expect(await screen.findByText(text.exportFailed)).toBeInTheDocument();
    expect(saved).toEqual([]);
  });

  it('memberi tahu bila ekspor Excel ditolak karena Izinnya dicabut', async () => {
    server.use(
      signedInAs(reportReader),
      serveTrialBalance(march).handler,
      http.get('/api/v1/reports/trial-balance/export', ({ response }) =>
        response.untyped(Response.json(permissionDenied, { status: 403 })),
      ),
    );
    const user = userEvent.setup();
    renderApp('/finance/trial-balance?date_from=2026-03-01&date_to=2026-03-31');
    await screen.findByText(text.refLabel('1101', 'Kas'));

    await user.click(screen.getByRole('button', { name: text.exportExcel }));

    expect(await screen.findByText(text.exportRejected(messages.noPermission))).toBeInTheDocument();
    expect(screen.queryByText(text.exportFailed)).not.toBeInTheDocument();
  });

  it('menandai total yang seimbang dan yang tidak', async () => {
    const balanced: TrialBalance = {
      ...march,
      rows: march.rows.slice(0, 2),
      totals: {
        opening_debit: '12500000.5',
        opening_credit: '12500000.5',
        debit: '4000000',
        credit: '4000000',
        closing_debit: '12500000.5',
        closing_credit: '12500000.5',
      },
    };
    server.use(signedInAs(reportReader), serveTrialBalance(balanced).handler);
    const { unmount } = renderApp('/finance/trial-balance?date_from=2026-03-01&date_to=2026-03-31');

    const totals = within(await screen.findByLabelText(text.totalLabel));
    expect(totals.getAllByText('12.500.000,50')).toHaveLength(4);
    expect(totals.getAllByText('4.000.000,00')).toHaveLength(2);
    expect(screen.getByText(text.balanced)).toBeInTheDocument();
    unmount();

    server.use(serveTrialBalance(march).handler);
    renderApp('/finance/trial-balance?date_from=2026-03-01&date_to=2026-03-31');
    expect(await screen.findByText(text.unbalanced)).toBeInTheDocument();
  });

  it('mengisi rentang bulan ini bila tanggal kosong, dan menolak rentang terbalik', async () => {
    const report = serveTrialBalance(march);
    server.use(signedInAs(reportReader), report.handler);
    const { unmount } = renderApp('/finance/trial-balance');

    await screen.findByText(text.refLabel('1101', 'Kas'));
    expect(report.queries.at(-1)?.date_from).toMatch(/^\d{4}-\d{2}-01$/);
    unmount();

    const reversed = serveTrialBalance(march);
    server.use(reversed.handler);
    renderApp('/finance/trial-balance?date_from=2026-03-31&date_to=2026-03-01');
    expect(await screen.findByText(text.invalidRange)).toBeInTheDocument();
    await waitFor(() => {
      expect(reversed.queries).toHaveLength(0);
    });
  });

  it('tidak tampil bagi User tanpa journal_entry.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/finance/trial-balance');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.reports, messages.nav.trialBalance),
    ).not.toBeInTheDocument();
  });
});

describe('Neraca Saldo tercetak', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('dibuka dari tombol Cetak dengan rentang yang tampil', async () => {
    server.use(signedInAs(reportReader), serveTrialBalance(march).handler);
    renderApp('/finance/trial-balance?date_from=2026-03-01&date_to=2026-03-31');
    await screen.findByText(text.refLabel('1101', 'Kas'));

    expect(linkSearch(screen.getByRole('link', { name: text.print }))).toEqual({
      path: '/print/finance/trial-balance',
      date_from: '2026-03-01',
      date_to: '2026-03-31',
    });
  });

  it('mencetak kop dan angkanya di A4 mendatar tanpa chrome aplikasi', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 12, 9, 5));
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    server.use(signedInAs(reportReader), serveTrialBalance(march).handler);
    const user = userEvent.setup();
    renderApp('/print/finance/trial-balance?date_from=2026-03-01&date_to=2026-03-31');
    await screen.findByText(text.refLabel('1101', 'Kas'));

    // The reader holds journal_entry.read alone, not company_settings.read.
    expect(kopLines()).toEqual([
      company.legal_name,
      `NPWP ${company.npwp}`,
      'Neraca Saldo',
      '1 Maret 2026 s.d. 31 Maret 2026',
      '(Dinyatakan dalam Rupiah)',
      'Dicetak 12 Desember 2026 09:05 oleh Pembaca JSM',
    ]);
    expect(cells('1101', 'Kas')).toEqual([
      '1101 — Kas',
      '12.500.000,50',
      '',
      '',
      '4.000.000,00',
      '8.500.000,50',
      '',
    ]);
    expect(pageRule()).toContain('size: A4 landscape');
    // The button that prints is not printed.
    expect(pageRule()).toMatch(/@media print { .printed-report-controls { display: none/);
    expect(
      screen.getByRole('button', { name: text.print }).closest('.printed-report-controls'),
    ).not.toBeNull();
    expect(screen.queryByText(messages.appName)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: text.print }));
    expect(print).toHaveBeenCalledOnce();
  });
});
