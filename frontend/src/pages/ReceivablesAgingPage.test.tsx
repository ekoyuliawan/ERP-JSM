import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AgingAmounts, Me, ReceivablesAging } from '../lib/api/client';
import { messages } from '../lib/messages';
import {
  admin,
  company,
  customerPaymentReader,
  financialReportReader,
  reportReader,
  signedInAs,
} from '../test/auth';
import { captureDownloads, xlsxResponse } from '../test/downloads';
import { budi, idr, sinar } from '../test/fixtures';
import { kopLines, linkSearch, pageRule } from '../test/print';
import { menuEntry, openModule } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.receivablesAging;

function buckets(
  current: string,
  days1To30: string,
  days31To60: string,
  days61To90: string,
  over90: string,
  total: string,
): AgingAmounts {
  return {
    current,
    days_1_30: days1To30,
    days_31_60: days31To60,
    days_61_90: days61To90,
    over_90: over90,
    total,
  };
}

// 2027-03-31, worked out by hand. SINAR owes 500.000 that fell due on 2027-03-15 (16 days) and 100.000
// that falls due on 2027-04-15, and holds 200.000 of Kredit Pelanggan; BUDI holds only 50.000 of credit.
const march: ReceivablesAging = {
  as_of: '2027-03-31',
  currency: idr,
  customers: [
    {
      customer: sinar,
      invoices: [
        {
          kind: 'SALES_INVOICE',
          id: '0190f1d2-0000-7000-8000-0000000f0001',
          number: 'INV/2027/02/0001',
          invoice_date: '2027-02-13',
          due_date: '2027-03-15',
          days_overdue: 16,
          outstanding: '500000',
          bucket: 'DAYS_1_30',
        },
        {
          kind: 'OPENING_RECEIVABLE',
          id: '0190f1d2-0000-7000-8000-0000000f0002',
          number: 'FP-LAMA-1',
          invoice_date: '2026-12-01',
          due_date: '2027-04-15',
          days_overdue: 0,
          outstanding: '100000',
          bucket: 'CURRENT',
        },
      ],
      buckets: buckets('100000', '500000', '0', '0', '0', '600000'),
      credit: '200000',
      balance: '400000',
    },
    {
      customer: budi,
      invoices: [],
      buckets: buckets('0', '0', '0', '0', '0', '0'),
      credit: '50000',
      balance: '-50000',
    },
  ],
  totals: {
    buckets: buckets('100000', '500000', '0', '0', '0', '600000'),
    credit: '250000',
    balance: '350000',
  },
};

function serveAging(report: ReceivablesAging) {
  const queries: Record<string, string>[] = [];
  const handler = http.get('/api/v1/reports/receivables-aging', ({ request, response }) => {
    queries.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
    return response(200).json(report);
  });
  return { handler, queries };
}

/** The text of every cell of every body row, a row to a line. */
function tableLines(): string[] {
  return screen
    .getAllByRole('row')
    .filter((row) => within(row).queryAllByRole('columnheader').length === 0)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent)
        .join(' | '),
    );
}

async function openAgingAs(me: Me, path: string, report = march) {
  const served = serveAging(report);
  server.use(signedInAs(me), served.handler);
  const user = userEvent.setup();
  renderApp(path);
  await screen.findByText(text.customerTotal('SINAR'));
  return { user, queries: served.queries };
}

describe('Umur Piutang', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('menyusun faktur terbuka per Pelanggan menurut kelompok umur dengan baris Kredit Pelanggan dan total', async () => {
    const { queries } = await openAgingAs(
      financialReportReader,
      '/sales/receivables-aging?as_of=2027-03-31',
    );

    expect(queries.at(-1)).toEqual({ as_of: '2027-03-31' });
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      text.customerOrInvoiceLabel,
      text.invoiceDateLabel,
      text.dueDateLabel,
      text.daysOverdueLabel,
      text.current,
      text.days1To30,
      text.days31To60,
      text.days61To90,
      text.over90,
      text.amountLabel,
    ]);
    expect(tableLines()).toEqual([
      'SINAR — PT Sinar Jaya',
      'INV/2027/02/0001 | 13 Feb 2027 | 15 Mar 2027 | 16 |  | 500.000,00 |  |  |  | 500.000,00',
      'FP-LAMA-1 | 1 Des 2026 | 15 Apr 2027 | 0 | 100.000,00 |  |  |  |  | 100.000,00',
      `${text.creditLabel} |  |  |  |  |  |  |  |  | (200.000,00)`,
      `${text.customerTotal('SINAR')} |  |  |  | 100.000,00 | 500.000,00 | 0,00 | 0,00 | 0,00 | 400.000,00`,
      'BUDI — CV Budi',
      `${text.creditLabel} |  |  |  |  |  |  |  |  | (50.000,00)`,
      `${text.customerTotal('BUDI')} |  |  |  | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 | (50.000,00)`,
      `${text.creditLabel} |  |  |  |  |  |  |  |  | (250.000,00)`,
      `${messages.reports.totalLabel} |  |  |  | 100.000,00 | 500.000,00 | 0,00 | 0,00 | 0,00 | 350.000,00`,
    ]);
  });

  it('menunjukkan bahwa tidak ada piutang maupun Kredit Pelanggan pada tanggal itu', async () => {
    server.use(
      signedInAs(financialReportReader),
      serveAging({
        as_of: '2027-03-31',
        currency: idr,
        customers: [],
        totals: {
          buckets: buckets('0', '0', '0', '0', '0', '0'),
          credit: '0',
          balance: '0',
        },
      }).handler,
    );
    renderApp('/sales/receivables-aging?as_of=2027-03-31');

    expect(await screen.findByText(text.empty)).toBeInTheDocument();
  });

  it('menautkan nomor faktur ke dokumennya, bagi yang boleh membukanya', async () => {
    await openAgingAs(admin, '/sales/receivables-aging?as_of=2027-03-31');

    expect(screen.getByRole('link', { name: 'INV/2027/02/0001' })).toHaveAttribute(
      'href',
      '/sales/invoices/0190f1d2-0000-7000-8000-0000000f0001',
    );
    // The report names a Saldo Awal row by its line, which has no page.
    expect(screen.queryByRole('link', { name: 'FP-LAMA-1' })).not.toBeInTheDocument();
    expect(screen.getByText('FP-LAMA-1')).toBeInTheDocument();
  });

  it('menulis nomor faktur tanpa tautan bagi yang tidak boleh membuka dokumennya', async () => {
    await openAgingAs(financialReportReader, '/sales/receivables-aging?as_of=2027-03-31');

    expect(screen.queryByRole('link', { name: 'INV/2027/02/0001' })).not.toBeInTheDocument();
    expect(screen.getByText('INV/2027/02/0001')).toBeInTheDocument();
  });

  it('memakai hari ini sebagai tanggal bawaan', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 2, 31, 10, 0));
    const { queries } = await openAgingAs(financialReportReader, '/sales/receivables-aging');

    expect(queries.at(-1)).toEqual({ as_of: '2027-03-31' });
  });

  it('menampilkan penolakan tanggal pada field tanggal', async () => {
    server.use(
      signedInAs(financialReportReader),
      http.get('/api/v1/reports/receivables-aging', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'as_of', message: 'wajib diisi' }],
        }),
      ),
    );
    renderApp('/sales/receivables-aging?as_of=2027-03-31');

    expect(await screen.findByText('Wajib diisi')).toBeInTheDocument();
    expect(screen.getByLabelText(messages.reports.asOfLabel)).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it.each([
    ['financial_report.read', financialReportReader],
    ['customer_payment.read', customerPaymentReader],
  ])('dapat dibuka dan berada di menu Laporan bagi pemegang %s', async (_permission, me) => {
    await openAgingAs(me, '/sales/receivables-aging?as_of=2027-03-31');

    const panel = await openModule(userEvent.setup(), messages.nav.reports);
    expect(
      within(panel).getByRole('link', { name: messages.nav.receivablesAging }),
    ).toHaveAttribute('href', '/sales/receivables-aging');
  });

  it('tidak tampil bagi User tanpa kedua izin itu, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(reportReader));
    renderApp('/sales/receivables-aging');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.reports, messages.nav.receivablesAging),
    ).not.toBeInTheDocument();
  });

  it('mengunduh Umur Piutang yang tampil sebagai Excel', async () => {
    const exports: Record<string, string>[] = [];
    server.use(
      http.get('/api/v1/reports/receivables-aging/export', ({ request, response }) => {
        exports.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
        return response.untyped(xlsxResponse('Umur-Piutang_2027-03-31.xlsx'));
      }),
    );
    const saved = captureDownloads();
    const { user } = await openAgingAs(admin, '/sales/receivables-aging?as_of=2027-03-31');

    await user.click(screen.getByRole('button', { name: messages.reports.exportExcel }));

    await waitFor(() => {
      expect(saved).toEqual(['Umur-Piutang_2027-03-31.xlsx']);
    });
    expect(exports).toEqual([{ as_of: '2027-03-31' }]);
  });
});

describe('Umur Piutang tercetak', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('dibuka dari tombol Cetak dengan tanggal yang tampil', async () => {
    await openAgingAs(admin, '/sales/receivables-aging?as_of=2027-03-31');

    expect(linkSearch(screen.getByRole('link', { name: messages.reports.print }))).toEqual({
      path: '/print/sales/receivables-aging',
      as_of: '2027-03-31',
    });
  });

  it('mencetak kop per tanggal, baris Kredit Pelanggan, dan total di A4 mendatar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 3, 2, 14, 30));
    server.use(signedInAs(customerPaymentReader), serveAging(march).handler);
    renderApp('/print/sales/receivables-aging?as_of=2027-03-31');
    await screen.findByText(text.customerTotal('SINAR'));

    expect(kopLines()).toEqual([
      company.legal_name,
      `NPWP ${company.npwp}`,
      text.title,
      'Per 31 Maret 2027',
      '(Dinyatakan dalam Rupiah)',
      `Dicetak 2 April 2027 14:30 oleh ${customerPaymentReader.name}`,
    ]);
    expect(tableLines()).toContain(
      `${messages.reports.totalLabel} |  |  |  | 100.000,00 | 500.000,00 | 0,00 | 0,00 | 0,00 | 350.000,00`,
    );
    expect(pageRule()).toContain('size: A4 landscape');
  });
});
