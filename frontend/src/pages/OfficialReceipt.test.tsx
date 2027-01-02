import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { CustomerPayment, Me, SalesInvoice, Settlement } from '../lib/api/client';
import { messages } from '../lib/messages';
import { company, customerPaymentReader, salesInvoiceReader, signedInAs } from '../test/auth';
import { customerPayment, salesInvoice } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.officialReceipt;
const signing = {
  ...company,
  signing_city: 'Jakarta',
  signatory_name: 'Budi Santoso',
  signatory_title: 'Direktur',
};

const unpaid: Settlement = {
  outstanding: '13320000',
  status: 'UNPAID',
  payments: [],
  credit_notes: [],
  pending_payments: [],
};
const posted = salesInvoice.posted({
  total_after_credit_notes: '13320000',
  settlement: unpaid,
});
const paid = salesInvoice.posted({
  total_after_credit_notes: '13320000',
  settlement: { ...unpaid, outstanding: '0', status: 'PAID' },
});

function openInvoiceReceipt(invoice: SalesInvoice, reader: Me = salesInvoiceReader) {
  server.use(
    signedInAs({ ...reader, company: signing }),
    http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
      response(200).json(invoice),
    ),
  );
  renderApp(`/print/sales/invoices/${invoice.id}/receipt`);
}

function openPaymentReceipt(payment: CustomerPayment) {
  server.use(
    signedInAs({ ...customerPaymentReader, company: signing }),
    http.get('/api/v1/customer-payments/{customerPaymentId}', ({ response }) =>
      response(200).json(payment),
    ),
  );
  renderApp(`/print/sales/customer-payments/${payment.id}/receipt`);
}

/** The value next to a label of the Kuitansi. */
function valueOf(label: string): string | null {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent ?? null;
}

function printButton() {
  return screen.findByRole('button', { name: messages.reports.print });
}

describe('Cetak Kuitansi dari Faktur Penjualan', () => {
  it('faktur belum lunas: nominal, terbilang, untuk pembayaran, penanda tangan, Meterai, dan catatan', async () => {
    openInvoiceReceipt(posted);
    await printButton();

    expect(screen.getByRole('heading', { name: text.title })).toBeInTheDocument();
    expect(within(screen.getByRole('banner')).getByText(company.legal_name)).toBeInTheDocument();
    expect(valueOf(text.invoiceNumberLabel)).toBe('INV/2026/03/0001');
    expect(valueOf(text.receivedFromLabel)).toBe('PT Sinar Jaya');
    expect(valueOf(text.inWordsLabel)).toBe('Tiga belas juta tiga ratus dua puluh ribu rupiah');
    expect(valueOf(text.purposeLabel)).toBe('INV/2026/03/0001, Jasa Outsourcing Maret');
    expect(screen.getByText('Rp 13.320.000,00')).toBeInTheDocument();
    expect(screen.getByText('Jakarta, 10 Maret 2026')).toBeInTheDocument();
    expect(screen.getByText('Budi Santoso')).toBeInTheDocument();
    expect(screen.getByText('Direktur')).toBeInTheDocument();
    expect(screen.getByText(text.stampDuty)).toBeInTheDocument();
    expect(screen.getByText(text.awaitingFunds)).toBeInTheDocument();
  });

  it('faktur lunas: tanpa catatan', async () => {
    openInvoiceReceipt(paid);
    await printButton();

    expect(screen.getByText('Rp 13.320.000,00')).toBeInTheDocument();
    expect(screen.queryByText(text.awaitingFunds)).not.toBeInTheDocument();
  });

  it('dengan Nota Kredit sebagian dan lebih dari satu baris: nominal sesudahnya', async () => {
    const [line] = posted.lines;
    if (line === undefined) {
      throw new Error('the fixture has a line');
    }
    openInvoiceReceipt({
      ...posted,
      lines: [line, { ...line, line_no: 2, description: 'Jasa Kebersihan' }],
      total_after_credit_notes: '10000000',
    });
    await printButton();

    expect(screen.getByText('Rp 10.000.000,00')).toBeInTheDocument();
    expect(valueOf(text.inWordsLabel)).toBe('Sepuluh juta rupiah');
    expect(valueOf(text.purposeLabel)).toBe('INV/2026/03/0001, Jasa Outsourcing Maret dan lainnya');
  });

  const collected: Partial<SalesInvoice> = {
    vat_collector: 'OTHER',
    ppn_collected_by_customer: true,
    ppn_collected: '1320000',
    net_total: '12000000',
  };
  const excluded = (amount: string) =>
    `Belum termasuk PPN Rp ${amount} yang dipungut dan disetor oleh Pelanggan.`;

  it.each([
    ['belum lunas', posted],
    ['lunas', paid],
  ])('Pemungut PPN, %s: nominal Tagihan bersih dan PPN yang tidak termasuk', async (_, of) => {
    openInvoiceReceipt({ ...of, ...collected, total_after_credit_notes: '12000000' });
    await printButton();

    expect(screen.getByText('Rp 12.000.000,00')).toBeInTheDocument();
    expect(valueOf(text.inWordsLabel)).toBe('Dua belas juta rupiah');
    expect(screen.getByText(excluded('1.320.000,00'))).toBeInTheDocument();
  });

  it('Pemungut PPN dengan Nota Kredit sebagian: PPN yang disebut sudah dikurangi PPN-nya', async () => {
    openInvoiceReceipt({
      ...posted,
      ...collected,
      total_after_credit_notes: '7000000',
      settlement: {
        ...unpaid,
        credit_notes: [
          {
            credit_note_id: '0190f1d2-0000-7000-8000-00000000f201',
            number: 'NK/2026/03/0001',
            document_date: '2026-03-20',
            total: '5550000',
            reduction: '5000000',
          },
        ],
      },
    });
    await printButton();

    expect(screen.getByText('Rp 7.000.000,00')).toBeInTheDocument();
    expect(screen.getByText(excluded('770.000,00'))).toBeInTheDocument();
  });

  it('bukan Pemungut PPN: tanpa baris PPN', async () => {
    openInvoiceReceipt(posted);
    await printButton();

    expect(screen.queryByText(/^Belum termasuk PPN/)).not.toBeInTheDocument();
  });

  it('tanpa kota penandatanganan, tanggal faktur tetap tercetak', async () => {
    server.use(
      signedInAs(salesInvoiceReader),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(posted),
      ),
    );
    renderApp(`/print/sales/invoices/${posted.id}/receipt`);
    await printButton();

    expect(valueOf(text.dateLabel)).toBe('10 Maret 2026');
  });

  it.each([
    ['Draf', salesInvoice.draft(), text.invoice.notPrintable],
    ['Diajukan', salesInvoice.submitted(), text.invoice.notPrintable],
    ['Batal', salesInvoice.voided(), text.invoice.notPrintable],
    [
      'habis dibatalkan Nota Kredit',
      { ...paid, total_after_credit_notes: '0' },
      text.invoice.nothingToReceipt,
    ],
  ])('faktur %s: hanya penjelasan', async (_, invoice, explanation) => {
    openInvoiceReceipt(invoice);

    expect(await screen.findByText(explanation)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.reports.print })).not.toBeInTheDocument();
  });
});

const received = customerPayment.posted();
const [first, second] = received.allocations;
if (first === undefined || second === undefined) {
  throw new Error('the fixture settles two invoices');
}

describe('Cetak Kuitansi dari Penerimaan Pelanggan', () => {
  it('menyebut Uang Muka Pelanggan yang diterima sebagai uang muka, bukan faktur', async () => {
    openPaymentReceipt({
      ...received,
      allocations: [
        first,
        {
          ...second,
          invoice: { ...second.invoice, kind: 'CUSTOMER_DEPOSIT', number: 'UMP/2026/12/0001' },
        },
      ],
    });
    await printButton();

    expect(valueOf(text.purposeLabel)).toBe('Faktur INV/2026/12/0001, Uang Muka UMP/2026/12/0001');
  });

  it('dua faktur dengan PPh 23: Tunai diterima, semua nomor faktur, dan PPh 23 sebagai keterangan', async () => {
    openPaymentReceipt({
      ...received,
      allocations: [
        { ...first, pph23_withheld: '12000', settled: '612000' },
        { ...second, pph23_withheld: '8000', settled: '408000' },
      ],
    });
    await printButton();

    expect(valueOf(text.paymentNumberLabel)).toBe('PP/BCA/2026/12/0001');
    expect(valueOf(text.receivedFromLabel)).toBe('PT Sinar Jaya');
    expect(valueOf(text.inWordsLabel)).toBe('Satu juta rupiah');
    expect(valueOf(text.purposeLabel)).toBe(
      'Faktur INV/2026/12/0001, INV-2025/0412\nPPh 23 dipotong Rp 20.000,00',
    );
    expect(screen.getByText('Rp 1.000.000,00')).toBeInTheDocument();
    expect(screen.getByText('Jakarta, 10 Desember 2026')).toBeInTheDocument();
    expect(screen.getByText(text.stampDuty)).toBeInTheDocument();
    expect(screen.queryByText(text.awaitingFunds)).not.toBeInTheDocument();
  });

  it.each([
    ['Tunai nol', { ...received, cash_received: '0' }, text.payment.nothingToReceipt],
    ['Batal', customerPayment.voided(), text.payment.notPrintable],
    ['Draf', customerPayment.draft(), text.payment.notPrintable],
  ])('penerimaan %s: hanya penjelasan', async (_, payment, explanation) => {
    openPaymentReceipt(payment);

    expect(await screen.findByText(explanation)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.reports.print })).not.toBeInTheDocument();
  });
});

describe('tautan Cetak Kuitansi', () => {
  const link = () => screen.queryByRole('link', { name: text.print });

  it.each([
    ['POSTED', posted, true],
    ['POSTED yang habis dibatalkan', { ...paid, total_after_credit_notes: '0' }, false],
    ['DRAFT', salesInvoice.draft(), false],
    ['VOIDED', salesInvoice.voided(), false],
  ])('di rincian faktur %s', async (_, invoice, shown) => {
    server.use(
      signedInAs(salesInvoiceReader),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(invoice),
      ),
    );
    renderApp(`/sales/invoices/${invoice.id}`);
    await screen.findByRole('heading', { level: 1 });
    await screen.findAllByText('Jasa Outsourcing Maret');

    if (shown) {
      expect(link()).toHaveAttribute('href', `/print/sales/invoices/${invoice.id}/receipt`);
    } else {
      expect(link()).not.toBeInTheDocument();
    }
  });

  it.each([
    ['POSTED', received, true],
    ['POSTED dengan Tunai nol', { ...received, cash_received: '0' }, false],
    ['VOIDED', customerPayment.voided(), false],
  ])('di rincian penerimaan %s', async (_, payment, shown) => {
    server.use(
      signedInAs(customerPaymentReader),
      http.get('/api/v1/customer-payments/{customerPaymentId}', ({ response }) =>
        response(200).json(payment),
      ),
    );
    renderApp(`/sales/customer-payments/${payment.id}`);
    await screen.findByText('INV-2025/0412');

    if (shown) {
      expect(link()).toHaveAttribute(
        'href',
        `/print/sales/customer-payments/${payment.id}/receipt`,
      );
    } else {
      expect(link()).not.toBeInTheDocument();
    }
  });
});

describe('Untuk pembayaran dengan Hal dan Periode jasa', () => {
  const lines = salesInvoice.draft().lines;
  const two = [...lines, ...lines.map((line) => ({ ...line, line_no: 2 }))];
  const october = { service_period_from: '2026-10-01', service_period_to: '2026-10-01' };

  it.each([
    [
      'Hal dan Periode, tanpa "dan lainnya"',
      { subject: 'Jasa keamanan', ...october },
      'INV/2026/03/0001, Jasa keamanan, Periode Oktober 2026',
    ],
    ['Hal saja', { subject: 'Jasa keamanan' }, 'INV/2026/03/0001, Jasa keamanan'],
    [
      'Periode saja, sesudah teks baris',
      october,
      'INV/2026/03/0001, Jasa Outsourcing Maret dan lainnya, Periode Oktober 2026',
    ],
  ])('menulis %s', async (_, held, purpose) => {
    openInvoiceReceipt({ ...posted, lines: two, ...held });
    await printButton();

    expect(valueOf(text.purposeLabel)).toBe(purpose);
  });
});
