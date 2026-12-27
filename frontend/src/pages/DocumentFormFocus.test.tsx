import { screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { admin, signedInAs } from '../test/auth';
import {
  apBill,
  cashDisbursement,
  cashReceipt,
  cashTransfer,
  creditNote,
  customerPayment,
  customerRefund,
  manualJournal,
  openingReceivable,
  salesInvoice,
} from '../test/documents';
import { budi, idr } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { server } from '../test/server';

// Where each of the ten document forms puts the focus as it opens: on its first required header
// field that is empty, or on its first one when all are filled in.
const options = {
  currency: idr,
  customers: [],
  items: [],
  tax_codes: [],
  cost_centers: [],
  accounts: [],
  cash_accounts: [],
  fee_accounts: [],
  invoices: [],
  vendors: [],
};

const cases = [
  {
    name: 'Faktur Penjualan',
    page: '/sales/invoices',
    api: 'sales-invoices',
    fixtures: salesInvoice,
    onNew: messages.salesInvoices.customerLabel,
    onDraft: messages.salesInvoices.customerLabel,
  },
  {
    name: 'Nota Kredit',
    page: '/sales/credit-notes',
    api: 'credit-notes',
    fixtures: creditNote,
    onNew: messages.creditNotes.invoiceLabel,
    onDraft: messages.creditNotes.invoiceLabel,
  },
  {
    name: 'Pengembalian Dana Pelanggan',
    page: '/sales/customer-refunds',
    api: 'customer-refunds',
    fixtures: customerRefund,
    onNew: messages.customerRefunds.customerLabel,
    onDraft: messages.customerRefunds.customerLabel,
  },
  {
    name: 'Penerimaan Pelanggan',
    page: '/sales/customer-payments',
    api: 'customer-payments',
    fixtures: customerPayment,
    onNew: messages.customerPayments.customerLabel,
    onDraft: messages.customerPayments.customerLabel,
  },
  {
    name: 'Kas Keluar',
    page: '/cash-bank/disbursements',
    api: 'cash-disbursements',
    fixtures: cashDisbursement,
    onNew: messages.cashDisbursements.cashAccountLabel,
    onDraft: messages.cashDisbursements.cashAccountLabel,
  },
  {
    name: 'Kas Masuk',
    page: '/cash-bank/receipts',
    api: 'cash-receipts',
    fixtures: cashReceipt,
    onNew: messages.cashReceipts.cashAccountLabel,
    onDraft: messages.cashReceipts.cashAccountLabel,
  },
  {
    name: 'Transfer Kas/Bank',
    page: '/cash-bank/transfers',
    api: 'cash-transfers',
    fixtures: cashTransfer,
    onNew: messages.cashTransfers.sourceLabel,
    onDraft: messages.cashTransfers.sourceLabel,
  },
  {
    name: 'Jurnal Umum',
    page: '/finance/manual-journals',
    api: 'manual-journals',
    fixtures: manualJournal,
    // A new journal has its date filled in already.
    onNew: messages.manualJournals.descriptionLabel,
    onDraft: messages.manualJournals.dateLabel,
  },
  {
    name: 'Saldo Awal Piutang',
    page: '/sales/opening-receivables',
    api: 'opening-receivables',
    fixtures: openingReceivable,
    onNew: messages.openingReceivables.dateLabel,
    onDraft: messages.openingReceivables.dateLabel,
  },
  {
    name: 'Tagihan Vendor',
    page: '/purchasing/bills',
    api: 'ap-bills',
    fixtures: apBill,
    onNew: messages.apBills.vendorLabel,
    onDraft: messages.apBills.vendorLabel,
  },
];

function serve(api: string, document: object) {
  server.use(
    signedInAs(admin),
    http.get(`${window.location.origin}/api/v1/${api}/form-options`, () =>
      HttpResponse.json(options),
    ),
    http.get(`${window.location.origin}/api/v1/${api}/:id`, () => HttpResponse.json(document)),
  );
}

/** The field labelled `label` has the focus, with neither a list nor a calendar open over it. */
async function expectFocusedField(label: string) {
  await waitFor(() => {
    expect(document.activeElement).toHaveAccessibleName(label);
  });
  expect(document.activeElement).not.toHaveAttribute('aria-expanded', 'true');
  expect(document.activeElement).not.toHaveAttribute('data-calendar-open', 'true');
}

describe.each(cases)('Fokus awal form $name', ({ page, api, fixtures, onNew, onDraft }) => {
  it('menaruh fokus pada isian wajib pertama yang kosong di form baru', async () => {
    serve(api, fixtures.draft());
    renderApp(`${page}/new`);

    await screen.findByRole('button', { name: messages.documentForm.save });
    await expectFocusedField(onNew);
  });

  it('menaruh fokus pada isian wajib pertama di form ubah yang semuanya terisi', async () => {
    serve(api, fixtures.draft());
    renderApp(`${page}/${fixtures.draft().id}/edit`);

    await screen.findByRole('button', { name: messages.documentForm.save });
    await expectFocusedField(onDraft);
  });
});

describe('Fokus awal salinan Faktur Penjualan', () => {
  it('menaruh fokus pada Pelanggan', async () => {
    serve('sales-invoices', salesInvoice.posted());
    renderApp(`/sales/invoices/new?copy_of=${salesInvoice.draft().id}`);

    await screen.findByRole('button', { name: messages.documentForm.save });
    await expectFocusedField(messages.salesInvoices.customerLabel);
  });
});

describe('Fokus awal Nota Kredit dari Faktur Penjualan', () => {
  it('melewati Faktur dan Tanggal yang sudah terisi, lalu menaruh fokus pada Alasan', async () => {
    const invoiceId = salesInvoice.draft().id;
    const offered = { id: invoiceId, number: 'INV/1', customer: budi, outstanding: '1000' };
    serve('credit-notes', creditNote.draft());
    server.use(
      http.get(`${window.location.origin}/api/v1/credit-notes/form-options`, () =>
        HttpResponse.json({ ...options, invoices: [offered] }),
      ),
      http.get(`${window.location.origin}/api/v1/credit-notes/invoice-lines`, () =>
        HttpResponse.json([]),
      ),
    );
    renderApp(`/sales/credit-notes/new?sales_invoice_id=${invoiceId}`);

    await screen.findByRole('button', { name: messages.documentForm.save });
    await expectFocusedField(messages.creditNotes.reasonLabel);
  });
});
