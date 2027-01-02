import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { CustomerDeposit, Settlement } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, company, signedInAs } from '../test/auth';
import { noHandoverSummary } from '../test/fixtures';
import { customerDeposit } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.customerDepositPrint;
const receipt = messages.officialReceipt;

const unpaid: Settlement = {
  outstanding: '13320000',
  status: 'UNPAID',
  payments: [],
  credit_notes: [],
  pending_payments: [],
};
const posted = customerDeposit.posted({ settlement: unpaid, customer_reference: 'PO-77' });
const paid = customerDeposit.posted({
  settlement: { ...unpaid, outstanding: '0', status: 'PAID' },
});

function collected(collector: 'GOVERNMENT' | 'OTHER', of = posted): CustomerDeposit {
  return {
    ...of,
    vat_collector: collector,
    ppn_collected_by_customer: true,
    ppn_collected: '1320000',
    net_total: '12000000',
  };
}

function open(deposit: CustomerDeposit, path: string) {
  server.use(
    signedInAs({
      ...admin,
      company: { ...company, payment_instructions: 'BCA 123 a.n. PT JSM' },
    }),
    http.get('/api/v1/customer-deposits/{customerDepositId}', ({ response }) =>
      response(200).json(deposit),
    ),
  );
  renderApp(path);
}

function valueOf(label: string): string | null {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent ?? null;
}

function printButton() {
  return screen.findByRole('button', { name: messages.reports.print });
}

describe('Cetak Faktur Uang Muka', () => {
  it('mencetak kop, nomor, Pelanggan, nilai, total, terbilang, dan Instruksi pembayaran', async () => {
    open(posted, `/print/sales/deposits/${posted.id}`);
    await printButton();

    expect(screen.getByRole('heading', { name: text.title })).toBeInTheDocument();
    expect(within(screen.getByRole('banner')).getByText(company.legal_name)).toBeInTheDocument();
    expect(valueOf(messages.salesInvoicePrint.numberLabel)).toBe('UMP/2026/03/0001');
    expect(valueOf(messages.salesInvoicePrint.customerReferenceLabel)).toBe('PO-77');
    expect(screen.getByText('PT Sinar Jaya')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Uang muka jasa outsourcing' })).toBeInTheDocument();
    const totals = within(screen.getByRole('region', { name: text.totalsTitle }));
    expect(totals.getAllByRole('row').map((row) => row.textContent)).toEqual([
      `${text.amountLabel}12.000.000,00`,
      `${messages.salesInvoicePrint.totalDppLabel}11.000.000,00`,
      `${messages.salesInvoicePrint.totalPpnLabel}1.320.000,00`,
      `${messages.salesInvoicePrint.totalLabel}13.320.000,00`,
    ]);
    expect(
      screen.getByText(
        messages.salesInvoicePrint.inWords('Tiga belas juta tiga ratus dua puluh ribu rupiah'),
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('BCA 123 a.n. PT JSM')).toBeInTheDocument();
  });

  it.each([
    ['GOVERNMENT', '02'],
    ['OTHER', '03'],
  ] as const)(
    'Pemungut PPN %s: baris PPN dipungut (kode %s), Tagihan bersih, dan Terbilangnya',
    async (collector, code) => {
      open(collected(collector), `/print/sales/deposits/${posted.id}`);
      await printButton();

      const totals = within(screen.getByRole('region', { name: text.totalsTitle }));
      expect(
        totals
          .getAllByRole('row')
          .map((row) => row.textContent)
          .slice(3),
      ).toEqual([
        `${messages.salesInvoicePrint.totalLabel}13.320.000,00`,
        `PPN dipungut dan disetor oleh Pelanggan (kode ${code})1.320.000,00`,
        `${messages.salesInvoicePrint.netTotalLabel}12.000.000,00`,
      ]);
      expect(
        screen.getByText(messages.salesInvoicePrint.inWords('Dua belas juta rupiah')),
      ).toBeInTheDocument();
    },
  );

  it('draf tidak dapat dicetak', async () => {
    const draft = customerDeposit.draft();
    open(draft, `/print/sales/deposits/${draft.id}`);

    expect(await screen.findByText(text.notPrintable)).toBeInTheDocument();
  });

  it('uang muka yang di-Void tercetak dengan tanda DIBATALKAN', async () => {
    const voided = customerDeposit.voided();
    open(voided, `/print/sales/deposits/${voided.id}`);
    await printButton();

    expect(screen.getByText(text.voided)).toBeInTheDocument();
  });

  it('uang muka yang diposting menawarkan Buat Tanda Terima', async () => {
    server.use(
      http.get('/api/v1/invoice-handovers', ({ response }) =>
        response(200).json({ items: [], total: 0, summary: noHandoverSummary }),
      ),
    );
    open(posted, `/sales/deposits/${posted.id}`);

    expect(
      await screen.findByRole('link', { name: messages.invoiceHandovers.create }),
    ).toHaveAttribute(
      'href',
      `/sales/invoice-handovers/new?customer_id=${posted.customer.id}&invoice_id=${posted.id}`,
    );
    expect(screen.getByText(messages.invoiceHandovers.none)).toBeInTheDocument();
  });

  it('halaman uang muka yang diposting menawarkan Cetak dan Cetak Kuitansi', async () => {
    open(posted, `/sales/deposits/${posted.id}`);

    expect(await screen.findByRole('link', { name: messages.reports.print })).toHaveAttribute(
      'href',
      `/print/sales/deposits/${posted.id}`,
    );
    expect(screen.getByRole('link', { name: receipt.print })).toHaveAttribute(
      'href',
      `/print/sales/deposits/${posted.id}/receipt`,
    );
  });
});

describe('Cetak Kuitansi dari Uang Muka Pelanggan', () => {
  it('belum diterima: nominal Total uang muka dengan catatan', async () => {
    open(posted, `/print/sales/deposits/${posted.id}/receipt`);
    await printButton();

    expect(valueOf(receipt.depositNumberLabel)).toBe('UMP/2026/03/0001');
    expect(valueOf(receipt.receivedFromLabel)).toBe('PT Sinar Jaya');
    expect(valueOf(receipt.purposeLabel)).toBe(
      'Uang Muka UMP/2026/03/0001, Uang muka jasa outsourcing',
    );
    expect(screen.getByText('Rp 13.320.000,00')).toBeInTheDocument();
    expect(screen.getByText(receipt.awaitingFunds)).toBeInTheDocument();
  });

  it('sudah diterima: tanpa catatan', async () => {
    open(paid, `/print/sales/deposits/${paid.id}/receipt`);
    await printButton();

    expect(screen.getByText('Rp 13.320.000,00')).toBeInTheDocument();
    expect(screen.queryByText(receipt.awaitingFunds)).not.toBeInTheDocument();
  });

  it.each([
    ['belum diterima', posted],
    ['sudah diterima', paid],
  ])('Pemungut PPN, %s: nominal Tagihan bersih dan PPN yang tidak termasuk', async (_, of) => {
    open(collected('OTHER', of), `/print/sales/deposits/${of.id}/receipt`);
    await printButton();

    expect(screen.getByText('Rp 12.000.000,00')).toBeInTheDocument();
    expect(valueOf(receipt.inWordsLabel)).toBe('Dua belas juta rupiah');
    expect(
      screen.getByText(
        'Belum termasuk PPN Rp 1.320.000,00 yang dipungut dan disetor oleh Pelanggan.',
      ),
    ).toBeInTheDocument();
  });

  it('draf tidak punya Kuitansi', async () => {
    const draft = customerDeposit.draft();
    open(draft, `/print/sales/deposits/${draft.id}/receipt`);

    expect(await screen.findByText(receipt.deposit.notPrintable)).toBeInTheDocument();
  });
});
