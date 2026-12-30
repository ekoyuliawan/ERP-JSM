import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { Me, VATReport, VATRow } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, financialReportReader, reportReader, signedInAs } from '../test/auth';
import { captureDownloads, xlsxResponse } from '../test/downloads';
import { menuEntry } from '../test/menu';
import { kopLines, linkSearch, pageRule } from '../test/print';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';
import { emptyVatReport, vatRow } from '../test/vat';

const text = messages.vatReport;

const bill: VATRow = {
  kind: 'AP_BILL',
  document_id: '0190f1d2-0000-7000-8000-000000002001',
  document_number: 'TV/2026/03/0007',
  document_date: '2026-03-12',
  tax_invoice_number: '01002600000099999',
  tax_invoice_date: '2025-11-30',
  party_name: 'PT Mitra Teknologi',
  party_npwp: null,
  dpp: '5500000',
  ppn: '660000',
  late_credit: true,
  void_date: null,
  receipt_voided: false,
};

const collectedId = '0190f1d2-0000-7000-8000-000000001005';
const collectedNoteId = '0190f1d2-0000-7000-8000-000000003001';

const march: VATReport = {
  ...emptyVatReport,
  output: {
    rows: [
      vatRow,
      {
        ...vatRow,
        document_id: '0190f1d2-0000-7000-8000-000000001002',
        document_number: 'INV/2026/03/0002',
        tax_invoice_number: null,
        tax_invoice_date: null,
        dpp: '5500000',
        ppn: '660000',
      },
    ],
    total_dpp: '16500000',
    total_ppn: '1980000',
  },
  input: { rows: [bill], total_dpp: '5500000', total_ppn: '660000' },
  voided_later: [
    {
      ...vatRow,
      document_id: '0190f1d2-0000-7000-8000-000000001003',
      document_number: 'INV/2026/03/0003',
      void_date: '2026-04-05',
    },
    {
      ...vatRow,
      kind: 'CUSTOMER_DEPOSIT',
      document_id: '0190f1d2-0000-7000-8000-000000001004',
      document_number: 'UMP/2026/03/0004',
      void_date: '2026-04-06',
      receipt_voided: true,
    },
  ],
  balance: '1320000',
  output_ledger: {
    ...emptyVatReport.output_ledger,
    reported: '1980000',
    movement: '1980000',
    difference: '0',
  },
  input_ledger: { account: null, reported: '660000', movement: null, difference: null },
};

function serveVatReport(report: VATReport) {
  const queries: Record<string, string>[] = [];
  const handler = http.get('/api/v1/reports/vat', ({ request, response }) => {
    queries.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
    return response(200).json(report);
  });
  return { handler, queries };
}

async function openVatReportAs(me: Me, report = march, search = 'period=2026-03') {
  const served = serveVatReport(report);
  server.use(signedInAs(me), served.handler);
  renderApp(`/finance/vat-report?${search}`);
  await screen.findByText(text.ledgerNote);
  return { user: userEvent.setup(), queries: served.queries };
}

/** The text of each cell in the row holding label. */
function cells(label: string): string[] {
  const tr = screen.getByText(label).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${label}`);
  }
  return within(tr)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
}

/** The amount beside a term of the summary. */
function figure(term: string): string {
  const summary = screen.getByRole('region', { name: text.summary });
  const label = within(summary).getByText(term);
  return label.nextElementSibling?.textContent ?? '';
}

describe('Laporan PPN', () => {
  it('meringkas PPN Keluaran, Nota Kredit, PPN Masukan, dan kurang bayar', async () => {
    await openVatReportAs(financialReportReader);

    expect(figure(text.output)).toBe('1.980.000,00');
    expect(figure(text.creditNotes)).toBe('0,00');
    expect(figure(text.input)).toBe('660.000,00');
    expect(figure(text.underpaid)).toBe('1.320.000,00');
    expect(screen.getByText(text.note)).toBeInTheDocument();
  });

  it('menyebut Lebih bayar bila Pajak Masukan lebih besar', async () => {
    await openVatReportAs(financialReportReader, { ...march, balance: '-250000' });

    expect(figure(text.overpaid)).toBe('250.000,00');
    expect(screen.queryByText(text.underpaid)).not.toBeInTheDocument();
  });

  it('merinci tiap dokumen dan menandai yang belum ber-Faktur Pajak, lewat 3 masa, dan di-void', async () => {
    await openVatReportAs(financialReportReader);

    expect(cells('INV/2026/03/0001').join(' | ')).toContain('04002600000012345');
    expect(cells('INV/2026/03/0001').join(' | ')).toContain('11.000.000,00');
    expect(cells('INV/2026/03/0002').join(' | ')).toContain(text.taxInvoiceMissing);
    expect(cells('TV/2026/03/0007').join(' | ')).toContain(text.lateCredit);
    expect(cells('INV/2026/03/0003').join(' | ')).toContain(text.voidedOn('5 Apr 2026'));
    expect(cells('UMP/2026/03/0004').join(' | ')).toContain(text.receiptVoidedOn('6 Apr 2026'));
    expect(screen.getByText(text.voidedLaterWarning)).toBeInTheDocument();
    // Sections without rows that are not the three summed ones are left out.
    expect(
      screen.queryByRole('heading', { name: text.inputWithoutTaxInvoice }),
    ).not.toBeInTheDocument();
  });

  it('menampilkan PPN Masukan tanpa Faktur Pajak dan yang tidak dapat dikreditkan terpisah', async () => {
    await openVatReportAs(financialReportReader, {
      ...march,
      input_without_tax_invoice: {
        rows: [{ ...bill, tax_invoice_number: null, tax_invoice_date: null, late_credit: false }],
        total_dpp: '5500000',
        total_ppn: '660000',
      },
      input_not_creditable: {
        rows: [{ ...bill, document_number: 'TV/2026/03/0008' }],
        total_dpp: '5500000',
        total_ppn: '660000',
      },
    });

    expect(screen.getByRole('heading', { name: text.inputWithoutTaxInvoice })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: text.inputNotCreditable })).toBeInTheDocument();
    expect(screen.getByText('TV/2026/03/0008')).toBeInTheDocument();
  });

  it('memisahkan PPN dipungut Pelanggan sesudah Nota Kredit, di luar Kurang bayar', async () => {
    await openVatReportAs(financialReportReader, {
      ...march,
      output_collected: {
        rows: [
          { ...vatRow, document_id: collectedId, document_number: 'INV/2026/03/0005' },
          {
            ...vatRow,
            kind: 'CREDIT_NOTE',
            document_id: collectedNoteId,
            document_number: 'NK/2026/03/0001',
            dpp: '-5500000',
            ppn: '-660000',
          },
        ],
        total_dpp: '5500000',
        total_ppn: '660000',
      },
    });

    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings.indexOf(text.outputCollected)).toBe(headings.indexOf(text.creditNotes) + 1);
    const section = screen.getByRole('region', { name: text.outputCollected });
    expect(within(section).getByText(text.outputCollectedNote)).toBeInTheDocument();
    expect(cells('NK/2026/03/0001').join(' | ')).toContain('(660.000,00)');
    expect(within(section).getByText(text.subtotal).closest('tr')).toHaveTextContent('660.000,00');
    expect(figure(text.underpaid)).toBe('1.320.000,00');
  });

  it('tidak menyebut PPN dipungut Pelanggan bila tidak ada', async () => {
    await openVatReportAs(financialReportReader);

    expect(screen.queryByRole('heading', { name: text.outputCollected })).not.toBeInTheDocument();
    expect(screen.queryByText(text.outputCollectedNote)).not.toBeInTheDocument();
  });

  it('membandingkan dengan buku besar, juga bila Akun PPN belum ditunjuk', async () => {
    await openVatReportAs(financialReportReader);

    const table = screen.getByRole('region', { name: text.ledgerTitle });
    const rows = within(table)
      .getAllByRole('row')
      .map((row) =>
        within(row)
          .queryAllByRole('cell')
          .map((cell) => cell.textContent),
      );
    expect(rows).toContainEqual([
      `${text.output}: 1201 — Piutang Usaha`,
      '1.980.000,00',
      '1.980.000,00',
      '0,00',
    ]);
    expect(rows).toContainEqual([`${text.input}: ${text.ledgerUnmapped}`, '', '660.000,00', '']);
  });

  it('menaut ke dokumen hanya bagi User yang boleh membacanya', async () => {
    await openVatReportAs(admin);

    expect(screen.getByRole('link', { name: 'INV/2026/03/0001' })).toHaveAttribute(
      'href',
      `/sales/invoices/${vatRow.document_id}`,
    );
    expect(screen.getByRole('link', { name: 'TV/2026/03/0007' })).toHaveAttribute(
      'href',
      `/purchasing/bills/${bill.document_id}`,
    );
  });

  it('tidak menaut bagi User tanpa izin membaca dokumennya', async () => {
    await openVatReportAs(financialReportReader);

    expect(screen.queryByRole('link', { name: 'INV/2026/03/0001' })).not.toBeInTheDocument();
  });

  it('memulai dari bulan berjalan dan mengganti Masa Pajak', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 4, 15, 10, 0));
    const { user, queries } = await openVatReportAs(financialReportReader, march, '');
    vi.useRealTimers();
    expect(queries.at(-1)).toEqual({ period: '2026-05' });

    await chooseOption(user, document.body, text.periodLabel, 'April 2026');

    await waitFor(() => {
      expect(queries.at(-1)).toEqual({ period: '2026-04' });
    });
  });

  it('menyatakan tiap bagian yang kosong', async () => {
    await openVatReportAs(financialReportReader, emptyVatReport);

    for (const section of [text.output, text.creditNotes, text.input]) {
      expect(screen.getByText(text.empty(section))).toBeInTheDocument();
    }
    expect(figure(text.underpaid)).toBe('0,00');
  });

  it('mengunduh Excel dan membuka cetakan untuk Masa Pajak yang tampil', async () => {
    const downloads = captureDownloads();
    const exported: Record<string, string>[] = [];
    server.use(
      http.get('/api/v1/reports/vat/export', ({ request, response }) => {
        exported.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
        return response.untyped(xlsxResponse('Laporan-PPN_2026-03.xlsx'));
      }),
    );
    const { user } = await openVatReportAs(financialReportReader);

    await user.click(screen.getByRole('button', { name: messages.reports.exportExcel }));

    await waitFor(() => {
      expect(downloads).toEqual(['Laporan-PPN_2026-03.xlsx']);
    });
    expect(exported).toEqual([{ period: '2026-03' }]);
    expect(linkSearch(screen.getByRole('link', { name: messages.reports.print }))).toEqual({
      path: '/print/finance/vat-report',
      period: '2026-03',
    });
  });

  it('mencetak Masa Pajak yang diminta dengan angka yang sama', async () => {
    const served = serveVatReport(march);
    server.use(signedInAs(financialReportReader), served.handler);
    renderApp('/print/finance/vat-report?period=2026-03');

    await screen.findByText('INV/2026/03/0001');

    expect(served.queries.at(-1)).toEqual({ period: '2026-03' });
    expect(kopLines()).toContain(text.printPeriod('Maret 2026'));
    expect(screen.getByText(text.note)).toBeVisible();
    expect(pageRule()).toContain('landscape');
    expect(figure(text.underpaid)).toBe('1.320.000,00');
    expect(screen.queryByRole('link', { name: 'INV/2026/03/0001' })).not.toBeInTheDocument();
  });

  it('tidak tampil bagi User tanpa financial_report.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(reportReader));
    renderApp('/finance/vat-report');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(await menuEntry(messages.nav.reports, messages.nav.vatReport)).not.toBeInTheDocument();
  });
});
