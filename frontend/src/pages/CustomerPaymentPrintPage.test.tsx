import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { CustomerPayment } from '../lib/api/client';
import { messages } from '../lib/messages';
import { company, customerPaymentReader, signedInAs } from '../test/auth';
import { approvedBy, customerPayment } from '../test/documents';
import { pageRule } from '../test/print';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.customerPaymentPrint;
const posted = customerPayment.posted({ notes: 'Pelunasan Desember' });
const [salesAllocation, openingAllocation] = posted.allocations;
if (salesAllocation === undefined || openingAllocation === undefined) {
  throw new Error('the fixture settles two invoices');
}

async function openPrint(document: CustomerPayment) {
  server.use(
    signedInAs(customerPaymentReader),
    http.get('/api/v1/customer-payments/{customerPaymentId}', ({ response }) =>
      response(200).json(document),
    ),
  );
  renderApp(`/print/sales/customer-payments/${document.id}`);
  // The heading also stands while it loads; only the loaded print has the button.
  await screen.findByRole('button', { name: messages.reports.print });
  return screen.getByRole('heading', { name: text.title });
}

/** Every row of the table inside an element, header and total included, as its cells' text. */
function rowsOf(element: Element): (string | null)[][] {
  return Array.from(element.querySelectorAll('tr'), (row) =>
    Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent),
  );
}

/** The table of the invoices the receipt settles. */
function allocationRows(): (string | null)[][] {
  const table = screen.getByText('INV/2026/12/0001').closest('table');
  if (table === null) {
    throw new Error('no printed allocations');
  }
  return rowsOf(table);
}

/** The amounts under that table: what was received, and what of it is Lebih bayar. */
function receivedRows(): (string | null)[][] {
  return rowsOf(screen.getByRole('region', { name: text.totalsTitle }));
}

const headings = [
  text.lineNumberLabel,
  text.invoiceLabel,
  text.invoiceDateLabel,
  text.dueDateLabel,
];

/** The value next to a label in the proof's heading block. */
function valueOf(label: string): string | null {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent ?? null;
}

describe('Cetak Bukti Penerimaan Pelanggan', () => {
  it('mencetak kop, Pelanggan, rekening, setiap faktur yang dilunasi, Tunai diterima, terbilang, dan tanda tangan', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const user = userEvent.setup();
    await openPrint(posted);

    const kop = screen.getByRole('banner');
    expect(within(kop).getByText(company.legal_name)).toBeInTheDocument();
    expect(within(kop).getByText(messages.reports.printNpwp(company.npwp))).toBeInTheDocument();
    expect(valueOf(text.numberLabel)).toBe('PP/BCA/2026/12/0001');
    expect(valueOf(text.dateLabel)).toBe('10 Des 2026');
    expect(valueOf(text.customerLabel)).toBe('SINAR — PT Sinar Jaya');
    expect(valueOf(text.cashAccountLabel)).toBe('BCA — Bank BCA Operasional');
    expect(valueOf(text.referenceLabel)).toBe('TRF-001');
    expect(valueOf(text.notesLabel)).toBe('Pelunasan Desember');

    expect(allocationRows()).toEqual([
      [...headings, text.cashLabel, text.settledLabel],
      ['1', 'INV/2026/12/0001', '1 Des 2026', '31 Des 2026', '600.000,00', '600.000,00'],
      ['2', 'INV-2025/0412', '20 Nov 2025', '20 Des 2025', '400.000,00', '400.000,00'],
      [text.totalLabel, '1.000.000,00', '1.000.000,00'],
    ]);
    expect(receivedRows()).toEqual([[text.cashReceivedLabel, '1.000.000,00']]);
    expect(pageRule()).toContain('size: A4 portrait');
    expect(screen.getByText(text.inWords('Satu juta rupiah'))).toBeInTheDocument();
    for (const role of [text.preparedBy, text.approvedBy, text.receivedBy]) {
      expect(screen.getByText(role)).toBeInTheDocument();
    }
    expect(screen.queryByText(text.voided)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: messages.reports.print }));
    expect(print).toHaveBeenCalledOnce();
    print.mockRestore();
  });

  it('merinci PPh 23 dipotong sehingga Tunai ditambah PPh 23 sama dengan Dilunasi', async () => {
    await openPrint(
      customerPayment.posted({
        cash_received: '10900000',
        allocations: [
          { ...salesAllocation, cash: '10900000', pph23_withheld: '200000', settled: '11100000' },
        ],
        total_settled: '11100000',
      }),
    );

    expect(allocationRows()).toEqual([
      [...headings, text.cashLabel, text.pph23Label, text.settledLabel],
      [
        '1',
        'INV/2026/12/0001',
        '1 Des 2026',
        '31 Des 2026',
        '10.900.000,00',
        '200.000,00',
        '11.100.000,00',
      ],
      [text.totalLabel, '10.900.000,00', '200.000,00', '11.100.000,00'],
    ]);
    expect(receivedRows()).toEqual([[text.cashReceivedLabel, '10.900.000,00']]);
    // One deduction column still fits A4 upright.
    expect(pageRule()).toContain('size: A4 portrait');
  });

  it('merinci Diskon pelunasan dan Kredit dipakai, dan menjumlah setiap kolom', async () => {
    await openPrint(
      customerPayment.posted({
        cash_received: '1200000',
        allocations: [
          { ...salesAllocation, cash: '1000000', discount: '20000', settled: '1020000' },
          { ...openingAllocation, cash: '200000', credit_used: '300000', settled: '500000' },
        ],
        total_settled: '1520000',
      }),
    );

    expect(allocationRows()).toEqual([
      [...headings, text.cashLabel, text.discountLabel, text.creditUsedLabel, text.settledLabel],
      [
        '1',
        'INV/2026/12/0001',
        '1 Des 2026',
        '31 Des 2026',
        '1.000.000,00',
        '20.000,00',
        '0,00',
        '1.020.000,00',
      ],
      [
        '2',
        'INV-2025/0412',
        '20 Nov 2025',
        '20 Des 2025',
        '200.000,00',
        '0,00',
        '300.000,00',
        '500.000,00',
      ],
      [text.totalLabel, '1.200.000,00', '20.000,00', '300.000,00', '1.520.000,00'],
    ]);
    // Two deduction columns or more crowd A4 upright; all three ran Dilunasi off the paper.
    expect(pageRule()).toContain('size: A4 landscape');
  });

  it('mencetak Lebih bayar di bawah Tunai diterima, dan terbilang atas Tunai diterima', async () => {
    await openPrint(customerPayment.posted({ cash_received: '1150000', overpayment: '150000' }));

    expect(allocationRows().at(-1)).toEqual([text.totalLabel, '1.000.000,00', '1.000.000,00']);
    expect(receivedRows()).toEqual([
      [text.cashReceivedLabel, '1.150.000,00'],
      [text.overpaymentLabel, '150.000,00'],
    ]);
    expect(
      screen.getByText(text.inWords('Satu juta seratus lima puluh ribu rupiah')),
    ).toBeInTheDocument();
  });

  it('mencetak nama penyetuju di kolom Disetujui oleh, dan hanya di situ', async () => {
    await openPrint(approvedBy(customerPayment.posted(), 'Ratna Wulandari'));

    expect(screen.getByText(text.approvedBy).parentElement).toHaveTextContent('Ratna Wulandari');
    expect(screen.getAllByText('Ratna Wulandari')).toHaveLength(1);
  });

  it('membiarkan kolom Disetujui oleh kosong tanpa persetujuan', async () => {
    await openPrint(customerPayment.posted());

    expect(screen.getByText(text.approvedBy).parentElement?.textContent).toBe(text.approvedBy);
  });

  it('menandai Penerimaan Pelanggan yang di-void', async () => {
    await openPrint(customerPayment.voided());

    expect(screen.getByText(text.voided)).toBeInTheDocument();
  });

  it('menolak mencetak Penerimaan Pelanggan yang belum diposting', async () => {
    server.use(
      signedInAs(customerPaymentReader),
      http.get('/api/v1/customer-payments/{customerPaymentId}', ({ response }) =>
        response(200).json(customerPayment.submitted()),
      ),
    );
    renderApp(`/print/sales/customer-payments/${customerPayment.draft().id}`);

    expect(await screen.findByText(text.notPrintable)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: text.title })).not.toBeInTheDocument();
  });
});
