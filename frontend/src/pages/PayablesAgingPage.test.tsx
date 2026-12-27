import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AgingAmounts, Me, PayablesAging } from '../lib/api/client';
import { messages } from '../lib/messages';
import {
  admin,
  financialReportReader,
  reportReader,
  signedInAs,
  vendorPaymentReader,
} from '../test/auth';
import { captureDownloads, xlsxResponse } from '../test/downloads';
import { idr } from '../test/fixtures';
import { menuEntry, openModule } from '../test/menu';
import { kopLines, linkSearch, pageRule } from '../test/print';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.payablesAging;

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

const vendor = {
  id: '0190f1d2-0000-7000-8000-0000000e0001',
  code: 'MT-01',
  name: 'PT Mitra Teknik',
};

// 2027-03-31: MT-01 is owed a Tagihan 16 days past due, a Uang Muka not yet due and an old bill.
const march: PayablesAging = {
  as_of: '2027-03-31',
  currency: idr,
  vendors: [
    {
      vendor,
      bills: [
        {
          kind: 'AP_BILL',
          id: '0190f1d2-0000-7000-8000-0000000e0002',
          number: 'TV/2027/02/0001',
          vendor_bill_number: 'INV-77',
          bill_date: '2027-02-13',
          due_date: '2027-03-15',
          days_overdue: 16,
          outstanding: '500000',
          bucket: 'DAYS_1_30',
        },
        {
          kind: 'VENDOR_DEPOSIT',
          id: '0190f1d2-0000-7000-8000-0000000e0003',
          number: 'UMV/2027/03/0001',
          vendor_bill_number: 'DP-9',
          bill_date: '2027-03-20',
          due_date: '2027-04-20',
          days_overdue: 0,
          outstanding: '100000',
          bucket: 'CURRENT',
        },
        {
          kind: 'OPENING_PAYABLE',
          id: '0190f1d2-0000-7000-8000-0000000e0004',
          number: 'SAU/2027/0001',
          vendor_bill_number: 'LAMA-1',
          bill_date: '2026-12-01',
          due_date: '2027-04-15',
          days_overdue: 0,
          outstanding: '50000',
          bucket: 'CURRENT',
        },
      ],
      buckets: buckets('150000', '500000', '0', '0', '0', '650000'),
    },
  ],
  totals: buckets('150000', '500000', '0', '0', '0', '650000'),
};

function serveAging(report: PayablesAging) {
  const queries: Record<string, string>[] = [];
  const handler = http.get('/api/v1/reports/payables-aging', ({ request, response }) => {
    queries.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
    return response(200).json(report);
  });
  return { queries, handler };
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

const totalLine = `${messages.reports.totalLabel} |  |  |  | 150.000,00 | 500.000,00 | 0,00 | 0,00 | 0,00 | 650.000,00`;

async function openAgingAs(me: Me, path: string) {
  const served = serveAging(march);
  server.use(signedInAs(me), served.handler);
  const user = userEvent.setup();
  renderApp(path);
  await screen.findByText(text.vendorTotal('MT-01'));
  return { user, queries: served.queries };
}

describe('Umur Utang', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('menyusun tagihan terbuka per Vendor menurut kelompok umur dengan total', async () => {
    const { queries } = await openAgingAs(
      financialReportReader,
      '/purchasing/payables-aging?as_of=2027-03-31',
    );

    expect(queries.at(-1)).toEqual({ as_of: '2027-03-31' });
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      text.vendorOrBillLabel,
      text.billDateLabel,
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
      'MT-01 — PT Mitra Teknik',
      'TV/2027/02/0001 (INV-77) | 13 Feb 2027 | 15 Mar 2027 | 16 |  | 500.000,00 |  |  |  | 500.000,00',
      'UMV/2027/03/0001 (DP-9) | 20 Mar 2027 | 20 Apr 2027 | 0 | 100.000,00 |  |  |  |  | 100.000,00',
      'LAMA-1 (SAU/2027/0001) | 1 Des 2026 | 15 Apr 2027 | 0 | 50.000,00 |  |  |  |  | 50.000,00',
      `${text.vendorTotal('MT-01')} |  |  |  | 150.000,00 | 500.000,00 | 0,00 | 0,00 | 0,00 | 650.000,00`,
      totalLine,
    ]);
    expect(screen.getByText(text.note)).toBeInTheDocument();
  });

  it('menunjukkan bahwa tidak ada utang pada tanggal itu', async () => {
    server.use(
      signedInAs(financialReportReader),
      serveAging({
        as_of: '2027-03-31',
        currency: idr,
        vendors: [],
        totals: buckets('0', '0', '0', '0', '0', '0'),
      }).handler,
    );
    renderApp('/purchasing/payables-aging?as_of=2027-03-31');

    expect(await screen.findByText(text.empty)).toBeInTheDocument();
  });

  it('memakai hari ini sebagai tanggal bawaan', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 2, 31, 10, 0));
    const { queries } = await openAgingAs(financialReportReader, '/purchasing/payables-aging');

    expect(queries.at(-1)).toEqual({ as_of: '2027-03-31' });
  });

  it('menampilkan penolakan tanggal pada field tanggal', async () => {
    server.use(
      signedInAs(financialReportReader),
      http.get('/api/v1/reports/payables-aging', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'as_of', message: 'wajib diisi' }],
        }),
      ),
    );
    renderApp('/purchasing/payables-aging?as_of=2027-03-31');

    expect(await screen.findByText('wajib diisi')).toBeInTheDocument();
    expect(screen.getByLabelText(messages.reports.asOfLabel)).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it.each([
    ['financial_report.read', financialReportReader],
    ['vendor_payment.read', vendorPaymentReader],
  ])('dapat dibuka dan berada di menu Laporan bagi pemegang %s', async (_permission, me) => {
    await openAgingAs(me, '/purchasing/payables-aging?as_of=2027-03-31');

    const panel = await openModule(userEvent.setup(), messages.nav.reports);
    expect(within(panel).getByRole('link', { name: messages.nav.payablesAging })).toHaveAttribute(
      'href',
      '/purchasing/payables-aging',
    );
  });

  it('tidak tampil bagi User tanpa kedua izin itu, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(reportReader));
    renderApp('/purchasing/payables-aging');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.reports, messages.nav.payablesAging),
    ).not.toBeInTheDocument();
  });

  it('mengunduh Umur Utang yang tampil sebagai Excel', async () => {
    const exports: Record<string, string>[] = [];
    server.use(
      http.get('/api/v1/reports/payables-aging/export', ({ request, response }) => {
        exports.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
        return response.untyped(xlsxResponse('Umur-Utang_2027-03-31.xlsx'));
      }),
    );
    const saved = captureDownloads();
    const { user } = await openAgingAs(admin, '/purchasing/payables-aging?as_of=2027-03-31');

    await user.click(screen.getByRole('button', { name: messages.reports.exportExcel }));

    await waitFor(() => {
      expect(saved).toEqual(['Umur-Utang_2027-03-31.xlsx']);
    });
    expect(exports).toEqual([{ as_of: '2027-03-31' }]);
  });
});

describe('Umur Utang tercetak', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('dibuka dari tombol Cetak dengan tanggal yang tampil', async () => {
    await openAgingAs(admin, '/purchasing/payables-aging?as_of=2027-03-31');

    expect(linkSearch(screen.getByRole('link', { name: messages.reports.print }))).toEqual({
      path: '/print/purchasing/payables-aging',
      as_of: '2027-03-31',
    });
  });

  it('mencetak kop per tanggal dan total di A4 mendatar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 3, 2, 14, 30));
    server.use(signedInAs(vendorPaymentReader), serveAging(march).handler);
    renderApp('/print/purchasing/payables-aging?as_of=2027-03-31');
    await screen.findByText(text.vendorTotal('MT-01'));

    expect(kopLines()).toContain('Per 31 Maret 2027');
    expect(kopLines()).toContain(text.title);
    expect(tableLines()).toContain(totalLine);
    expect(pageRule()).toContain('size: A4 landscape');
  });
});
