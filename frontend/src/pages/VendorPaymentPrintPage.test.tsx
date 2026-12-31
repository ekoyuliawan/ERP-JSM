import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { VendorPayment } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, company, signedInAs } from '../test/auth';
import { approvedBy, vendorPayment } from '../test/documents';
import { bankCharges } from '../test/fixtures';
import { pageRule } from '../test/print';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.vendorPaymentPrint;

async function openPrint(document: VendorPayment) {
  server.use(
    signedInAs(admin),
    http.get('/api/v1/vendor-payments/{vendorPaymentId}', ({ response }) =>
      response(200).json(document),
    ),
  );
  renderApp(`/print/purchasing/payments/${document.id}`);
  // The heading also stands while it loads; only the loaded print has the button.
  await screen.findByRole('button', { name: messages.reports.print });
}

/** The value next to a label in the proof's heading block. */
function valueOf(label: string): string | null {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent ?? null;
}

describe('Cetak Bukti Pembayaran Vendor', () => {
  it('mencetak kop, Vendor, rekening tujuan yang dibekukan, setiap tagihan, terbilang, dan tanda tangan', async () => {
    await openPrint(vendorPayment.posted({ notes: 'Pelunasan Maret' }));

    expect(screen.getByRole('heading', { name: text.title })).toBeInTheDocument();
    expect(within(screen.getByRole('banner')).getByText(company.legal_name)).toBeInTheDocument();
    expect(valueOf(text.numberLabel)).toBe('PV/BCA/2026/03/0001');
    expect(valueOf(text.vendorLabel)).toBe('MT-01 — PT Mitra Teknik');
    expect(valueOf(text.vendorBankLabel)).toBe(
      messages.vendorPayments.vendorBank('Bank Mandiri', '1310099887766', 'PT Mitra Teknik'),
    );
    expect(valueOf(text.cashAccountLabel)).toBe('BCA — Bank BCA Operasional');
    const table = screen.getByText('INV/2026/031').closest('table');
    if (table === null) {
      throw new Error('no printed allocations');
    }
    expect(
      Array.from(table.querySelectorAll('tr'), (row) =>
        Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent),
      ),
    ).toEqual([
      [
        text.lineNumberLabel,
        text.billLabel,
        text.billNumberLabel,
        text.dueDateLabel,
        text.cashLabel,
      ],
      ['1', 'TV/2026/03/0001', 'INV/2026/031', '9 Apr 2026', '10.900.000,00'],
      [text.totalLabel, '10.900.000,00'],
    ]);
    expect(
      screen.getByText(text.inWords('Sepuluh juta sembilan ratus ribu rupiah')),
    ).toBeInTheDocument();
    for (const role of [text.preparedBy, text.approvedBy, text.receivedBy]) {
      expect(screen.getByText(role)).toBeInTheDocument();
    }
    expect(screen.queryByText(text.voided)).not.toBeInTheDocument();
    expect(pageRule()).toContain('size: A4 portrait');
  });

  it('merinci Potongan dan Biaya transfer', async () => {
    const [allocation] = vendorPayment.draft().allocations;
    if (allocation === undefined) {
      throw new Error('no allocation');
    }
    await openPrint(
      vendorPayment.posted({
        allocations: [{ ...allocation, cash: '10682000', discount: '218000' }],
        total_cash: '10682000',
        total_discount: '218000',
        fee_account: bankCharges,
        fee_amount: '6500',
      }),
    );

    const table = screen.getByText('INV/2026/031').closest('table');
    if (table === null) {
      throw new Error('no printed allocations');
    }
    expect(within(table).getByText(text.discountLabel)).toBeInTheDocument();
    expect(within(table).getAllByText('218.000,00')).toHaveLength(2);
    const totals = screen.getByRole('region', { name: text.totalsTitle });
    expect(
      Array.from(totals.querySelectorAll('tr'), (row) =>
        Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent),
      ),
    ).toEqual([
      [text.totalCashLabel, '10.682.000,00'],
      [text.discountTotalLabel, '218.000,00'],
      [text.feeLabel, '6.500,00'],
      [text.outflowLabel, '10.688.500,00'],
    ]);
  });

  it('mencetak nama penyetuju di kolom Disetujui oleh, dan hanya di situ', async () => {
    await openPrint(approvedBy(vendorPayment.posted(), 'Ratna Wulandari'));

    expect(screen.getByText(text.approvedBy).parentElement).toHaveTextContent('Ratna Wulandari');
    expect(screen.getAllByText('Ratna Wulandari')).toHaveLength(1);
  });

  it('membiarkan kolom Disetujui oleh kosong tanpa persetujuan', async () => {
    await openPrint(vendorPayment.posted());

    expect(screen.getByText(text.approvedBy).parentElement?.textContent).toBe(text.approvedBy);
  });

  it('menandai yang dibatalkan', async () => {
    await openPrint(vendorPayment.voided());

    expect(screen.getByText(text.voided)).toBeInTheDocument();
  });
});
