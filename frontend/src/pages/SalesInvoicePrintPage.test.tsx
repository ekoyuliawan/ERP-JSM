import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { SalesInvoice } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, company, salesInvoiceReader, signedInAs } from '../test/auth';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.salesInvoicePrint;
const invoiceId = '0190f1d2-0000-7000-8000-00000000f001';

const posted: SalesInvoice = {
  id: invoiceId,
  draft_code: 'DRAFT-0001',
  number: 'INV/2026/03/0001',
  status: 'POSTED',
  customer: { id: '0190f1d2-0000-7000-8000-0000000c0001', code: 'SINAR', name: 'PT Sinar Jaya' },
  billed_customer: {
    name: 'PT Sinar Jaya Abadi',
    npwp: '0012345678901000',
    nitku: '0012345678901000000000',
    billing_address: 'Jl. Gatot Subroto 1, Jakarta',
  },
  invoice_date: '2026-03-10',
  due_date: '2026-04-09',
  customer_reference: 'PO-77',
  currency: { code: 'IDR', minor_unit: 2 },
  exchange_rate: '1',
  lines: [
    {
      line_no: 1,
      item: { id: '0190f1d2-0000-7000-8000-0000000b0001', code: 'JASA', name: 'Jasa Outsourcing' },
      description: 'Jasa Outsourcing Maret',
      quantity: '2.5',
      unit: 'Orang',
      unit_price: '4800000',
      amount: '12000000',
      tax_code: {
        id: '0190f1d2-0000-7000-8000-0000000d0012',
        code: 'PPN12',
        name: 'PPN 12%',
        is_active: true,
      },
      dpp_amount: '11000000',
      ppn_amount: '1320000',
      revenue_account: {
        id: '0190f1d2-0000-7000-8000-0000000a4101',
        code: '4101',
        name: 'Pendapatan Jasa',
      },
    },
  ],
  subtotal: '12000000',
  total_dpp: '11000000',
  total_ppn: '1320000',
  total: '13320000',
  version: 3,
  trail: {
    created_at: '2026-03-10T02:00:00Z',
    created_by: { id: admin.id, email: admin.email },
    updated_at: '2026-03-12T02:00:00Z',
    updated_by: { id: admin.id, email: admin.email },
    submitted_at: '2026-03-11T02:00:00Z',
    submitted_by: { id: admin.id, email: admin.email },
    posted_at: '2026-03-12T02:00:00Z',
    posted_by: { id: admin.id, email: admin.email },
  },
};

function serving(invoice: SalesInvoice) {
  return http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
    response(200).json(invoice),
  );
}

async function openPrint(invoice: SalesInvoice) {
  server.use(signedInAs(salesInvoiceReader), serving(invoice));
  renderApp(`/print/sales/invoices/${invoiceId}`);
  return screen.findByRole('heading', { name: text.title });
}

/** The value next to a label in the invoice's heading block. */
function valueOf(label: string): string | null {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent ?? null;
}

describe('Cetak Faktur Penjualan', () => {
  it('mencetak kop, Pelanggan, baris, total, terbilang, dan Instruksi pembayaran', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const user = userEvent.setup();
    await openPrint(posted);

    const kop = screen.getByRole('banner');
    expect(within(kop).getByText(company.legal_name)).toBeInTheDocument();
    expect(within(kop).getByText(messages.reports.printNpwp(company.npwp))).toBeInTheDocument();
    expect(within(kop).getByText(company.address)).toBeInTheDocument();
    expect(valueOf(text.numberLabel)).toBe('INV/2026/03/0001');
    expect(valueOf(text.dateLabel)).toBe('10 Mar 2026');
    expect(valueOf(text.dueDateLabel)).toBe('9 Apr 2026');
    expect(valueOf(text.customerReferenceLabel)).toBe('PO-77');

    // Billed to the Customer as frozen on the invoice, not as it is now.
    const billedTo = screen.getByRole('region', { name: text.billedToTitle });
    expect(within(billedTo).getByText('PT Sinar Jaya Abadi')).toBeInTheDocument();
    expect(within(billedTo).getByText('Jl. Gatot Subroto 1, Jakarta')).toBeInTheDocument();
    expect(within(billedTo).getByText(text.npwp('0012345678901000'))).toBeInTheDocument();

    // The lines come first; the totals have a table of their own.
    const [table] = screen.getAllByRole('table');
    if (table === undefined) {
      throw new Error('no printed lines');
    }
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['No', 'Barang/Jasa', 'Deskripsi', 'Kuantitas', 'Satuan', 'Harga Satuan', 'Jumlah']);
    const row = within(table).getByText('Jasa Outsourcing Maret').closest('tr');
    if (row === null) {
      throw new Error('no printed line');
    }
    expect(
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual([
      '1',
      'JASA Jasa Outsourcing',
      'Jasa Outsourcing Maret',
      '2,5',
      'Orang',
      '4.800.000,00',
      '12.000.000,00',
    ]);

    const totals = screen.getByRole('region', { name: text.totalsTitle });
    expect(
      within(totals)
        .getAllByRole('row')
        .map((r) => r.textContent),
    ).toEqual([
      'Subtotal12.000.000,00',
      'DPP Nilai Lain11.000.000,00',
      'PPN1.320.000,00',
      'Total13.320.000,00',
    ]);
    expect(
      screen.getByText(text.inWords('Tiga belas juta tiga ratus dua puluh ribu rupiah')),
    ).toBeInTheDocument();
    const instructions = screen.getByRole('region', { name: text.paymentInstructionsTitle });
    expect(instructions).toHaveTextContent(
      'Transfer ke BCA 123-456-7890 a.n. PT Jaya Sentosa Makmur',
    );
    const signature = screen.getByRole('region', { name: text.regards });
    expect(within(signature).getByText(company.legal_name)).toBeInTheDocument();
    expect(screen.queryByText(text.voided)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: messages.reports.print }));
    expect(print).toHaveBeenCalledOnce();
    print.mockRestore();
  });

  it('menandai Faktur yang di-void dengan DIBATALKAN', async () => {
    await openPrint({
      ...posted,
      status: 'VOIDED',
      trail: {
        ...posted.trail,
        void_date: '2026-04-02',
        void_reason: 'Salah harga',
      },
    });

    expect(screen.getByText(text.voided)).toBeInTheDocument();
  });

  it.each(['DRAFT', 'SUBMITTED'] as const)(
    'tidak mencetak Faktur %s dan menjelaskan alasannya',
    async (status) => {
      server.use(signedInAs(salesInvoiceReader), serving({ ...posted, status }));
      renderApp(`/print/sales/invoices/${invoiceId}`);

      expect(await screen.findByText(text.notPrintable)).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: messages.reports.print }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: text.title })).not.toBeInTheDocument();
    },
  );

  it('tidak mengeja terbilang Rupiah bila Base Currency bukan IDR', async () => {
    await openPrint({ ...posted, currency: { code: 'USD', minor_unit: 2 } });

    expect(screen.queryByText(/^Terbilang:/)).not.toBeInTheDocument();
  });
});
