import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { SalesInvoice } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, company, salesInvoiceReader, signedInAs } from '../test/auth';
import { salesInvoice } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.salesInvoicePrint;
const printed: Partial<SalesInvoice> = {
  customer_reference: 'PO-77',
  billed_customer: {
    name: 'PT Sinar Jaya Abadi',
    npwp: '0012345678901000',
    nitku: '0012345678901000000000',
    billing_address: 'Jl. Gatot Subroto 1, Jakarta',
  },
  lines: salesInvoice
    .draft()
    .lines.map((line) => ({ ...line, quantity: '2.5', unit_price: '4800000' })),
};
const posted = salesInvoice.posted(printed);
const depositDeducted = {
  customer_deposit_id: '0190f1d2-0000-7000-8000-00000000f301',
  number: 'UMP/2026/03/0001',
  pph23_amount: '0',
  ppn_collected_by_customer: true,
};
const invoiceId = posted.id;

function serving(invoice: SalesInvoice) {
  return http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
    response(200).json(invoice),
  );
}

async function openPrint(invoice: SalesInvoice) {
  server.use(signedInAs(salesInvoiceReader), serving(invoice));
  renderApp(`/print/sales/invoices/${invoiceId}`);
  // The heading also stands while it loads; only the loaded print has the button.
  await screen.findByRole('button', { name: messages.reports.print });
  return screen.getByRole('heading', { name: text.title });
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
    ).toEqual(['No', 'Barang/Jasa', 'Kuantitas', 'Satuan', 'Harga Satuan', 'Jumlah']);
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
      // The Deskripsi under the name, as it says more than the name does.
      'JASA — Jasa OutsourcingJasa Outsourcing Maret',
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

  it('mencetak diskon pelunasan dengan tanggal batasnya dari Termin yang dibekukan', async () => {
    await openPrint({
      ...posted,
      payment_term: {
        net_days: 30,
        discount_percent: '2.500000',
        discount_days: 10,
        discount_deadline: '2026-03-20',
      },
    });

    expect(screen.getByText(text.earlyDiscount('2,5', '20 Mar 2026'))).toBeInTheDocument();
  });

  it('tidak mencetak diskon pada Termin tanpa diskon pelunasan', async () => {
    await openPrint({ ...posted, payment_term: { net_days: 30 } });

    expect(screen.queryByText(/^Diskon /)).not.toBeInTheDocument();
  });

  it('menandai Faktur yang di-void dengan DIBATALKAN', async () => {
    await openPrint(salesInvoice.voided(printed));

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

  it('tidak mencetak baris Faktur Pajak selama belum dicatat', async () => {
    await openPrint(posted);
    expect(screen.queryByText(text.taxInvoiceLabel, { selector: 'dt' })).not.toBeInTheDocument();
  });

  it('mencetak Faktur Pajak yang tercatat bersama tanggalnya di kepala faktur', async () => {
    await openPrint(
      salesInvoice.posted({
        ...printed,
        tax_invoice: {
          number: '04002600000012345',
          date: '2026-03-12',
          first_date: '2026-03-12',
          recorded_at: '2026-03-12T03:00:00Z',
          recorded_by: { id: admin.id, email: admin.email, name: admin.name },
        },
      }),
    );

    expect(valueOf(text.taxInvoiceLabel)).toBe('04002600000012345, 12 Mar 2026');
  });

  it('tidak mengeja terbilang Rupiah bila Base Currency bukan IDR', async () => {
    await openPrint({ ...posted, currency: { code: 'USD', minor_unit: 2 } });

    expect(screen.queryByText(/^Terbilang:/)).not.toBeInTheDocument();
  });
});

describe('Cetak Faktur Penjualan yang memotong uang muka', () => {
  it('mencetak nomor uang muka, potongannya, PPN-nya, dan Tagihan bersih yang dieja', async () => {
    await openPrint(
      salesInvoice.posted({
        ...printed,
        deposits: [
          {
            customer_deposit_id: '0190f1d2-0000-7000-8000-00000000c401',
            number: 'UMP/2026/03/0001',
            amount: '6000000',
            ppn_amount: '660000',
            pph23_amount: '120000',
            ppn_collected_by_customer: false,
          },
        ],
        total_deposit: '6000000',
        total_deposit_ppn: '660000',
        net_total: '6660000',
      }),
    );

    const totals = screen.getByRole('region', { name: text.totalsTitle });
    const row = (label: string) =>
      within(totals).getByRole('rowheader', { name: label }).nextElementSibling?.textContent;
    expect(row(text.totalLabel)).toBe('13.320.000,00');
    expect(row(text.depositDeducted('UMP/2026/03/0001'))).toBe('6.000.000,00');
    expect(row(text.depositPpnDeducted('UMP/2026/03/0001'))).toBe('660.000,00');
    expect(row(text.netTotalLabel)).toBe('6.660.000,00');
    expect(
      screen.getByText(text.inWords('Enam juta enam ratus enam puluh ribu rupiah'), {
        exact: false,
      }),
    ).toBeInTheDocument();
  });
});

describe('Cetak Faktur Penjualan untuk Pemungut PPN', () => {
  /** The rows of the printed totals. */
  const totalRows = () =>
    within(screen.getByRole('region', { name: text.totalsTitle }))
      .getAllByRole('row')
      .map((row) => row.textContent);

  it.each([
    ['GOVERNMENT', '02'],
    ['OTHER', '03'],
  ] as const)(
    'mengurangkan PPN yang dipungut %s dengan kode %s, lalu Tagihan bersih dan Terbilangnya',
    async (collector, code) => {
      await openPrint({
        ...posted,
        vat_collector: collector,
        ppn_collected_by_customer: true,
        ppn_collected: '1320000',
        net_total: '12000000',
      });

      expect(totalRows()).toEqual([
        'Subtotal12.000.000,00',
        'DPP Nilai Lain11.000.000,00',
        'PPN1.320.000,00',
        'Total13.320.000,00',
        `PPN dipungut dan disetor oleh Pelanggan (kode ${code})1.320.000,00`,
        'Tagihan bersih12.000.000,00',
      ]);
      expect(screen.getByText(text.inWords('Dua belas juta rupiah'))).toBeInTheDocument();
    },
  );

  it('mengurangkan uang muka lebih dulu, lalu hanya PPN sisanya yang dipungut', async () => {
    await openPrint({
      ...posted,
      vat_collector: 'OTHER',
      ppn_collected_by_customer: true,
      ppn_collected: '990000',
      net_total: '9000000',
      deposits: [
        {
          ...depositDeducted,
          amount: '3000000',
          ppn_amount: '330000',
        },
      ],
    });

    expect(totalRows().slice(3)).toEqual([
      'Total13.320.000,00',
      `${text.depositDeducted(depositDeducted.number)}3.000.000,00`,
      `${text.depositPpnDeducted(depositDeducted.number)}330.000,00`,
      'PPN dipungut dan disetor oleh Pelanggan (kode 03)990.000,00',
      'Tagihan bersih9.000.000,00',
    ]);
  });
});

describe('Hal dan Periode di Faktur tercetak', () => {
  it.each([
    ['2026-10-01', '2026-10-01', 'Oktober 2026'],
    ['2026-10-01', '2026-12-01', 'Oktober sampai Desember 2026'],
    ['2026-12-01', '2027-01-01', 'Desember 2026 sampai Januari 2027'],
  ])('menulis periode %s sampai %s di bawah pihak yang ditagih', async (from, to, written) => {
    await openPrint(
      salesInvoice.posted({
        ...printed,
        subject: 'Jasa keamanan gedung',
        service_period_from: from,
        service_period_to: to,
      }),
    );

    expect(valueOf(text.subjectLabel)).toBe('Jasa keamanan gedung');
    expect(valueOf(text.periodLabel)).toBe(written);
  });

  it('tidak menampilkan Hal dan Periode yang kosong', async () => {
    await openPrint(posted);

    expect(screen.queryByText(text.subjectLabel)).not.toBeInTheDocument();
    expect(screen.queryByText(text.periodLabel)).not.toBeInTheDocument();
  });
});
