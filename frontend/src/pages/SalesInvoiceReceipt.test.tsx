import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type {
  CustomerPaymentFormOptions,
  CustomerPaymentInput,
  OpenInvoice,
  SalesInvoice,
  Settlement,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';
import { admin, salesInvoiceReader, signedInAs } from '../test/auth';
import { customerPayment, salesInvoice } from '../test/documents';
import { deferred } from '../test/deferred';
import { bcaRef, idr, sinar } from '../test/fixtures';
import { reconnectAndSettle } from '../test/reconnect';
import { renderApp } from '../test/renderApp';
import { retryButton } from '../test/retryButton';
import { http, server } from '../test/server';

const text = messages.customerPayments;
const shared = messages.documentForm;
const invoiceCycle = cycleText(salesInvoices);
const invoiceId = salesInvoice.draft().id;

const unpaid: Settlement = {
  outstanding: '13320000',
  status: 'UNPAID',
  payments: [],
  credit_notes: [],
};

function serveInvoice(invoice: SalesInvoice) {
  return http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
    response(200).json(invoice),
  );
}

async function openInvoice(invoice: SalesInvoice, me = admin) {
  server.use(signedInAs(me), serveInvoice(invoice));
  renderApp(`/sales/invoices/${invoiceId}`);
  await screen.findByRole('heading', {
    name: invoiceCycle.detailTitle(invoice.number ?? invoice.draft_code),
  });
}

function receiptLink(): HTMLElement | null {
  return screen.queryByRole('link', { name: text.createFromInvoice });
}

describe('Tombol Buat Penerimaan di Faktur Penjualan', () => {
  it('membuka form Penerimaan Pelanggan dengan faktur itu di alamatnya', async () => {
    await openInvoice(salesInvoice.posted({ settlement: unpaid }));

    expect(receiptLink()).toHaveAttribute(
      'href',
      `/sales/customer-payments/new?sales_invoice_id=${invoiceId}`,
    );
  });

  it('tidak ditawarkan untuk faktur yang tidak bersisa lagi', async () => {
    await openInvoice(
      salesInvoice.posted({ settlement: { ...unpaid, outstanding: '0', status: 'PAID' } }),
    );

    expect(receiptLink()).not.toBeInTheDocument();
  });

  it('tidak ditawarkan untuk faktur yang bukan Diposting', async () => {
    await openInvoice(salesInvoice.draft());

    expect(receiptLink()).not.toBeInTheDocument();
  });

  it('tidak ditawarkan tanpa izin customer_payment.create', async () => {
    await openInvoice(salesInvoice.posted({ settlement: unpaid }), salesInvoiceReader);

    expect(receiptLink()).not.toBeInTheDocument();
  });
});

const formOptions: CustomerPaymentFormOptions = {
  currency: idr,
  customers: [sinar],
  cash_accounts: [bcaRef],
};

/** The invoice as the server lists it among the open ones: PPh 23 estimated, a discount on offer. */
const source: OpenInvoice = {
  kind: 'SALES_INVOICE',
  id: invoiceId,
  number: 'INV/2026/03/0001',
  invoice_date: '2026-03-10',
  due_date: '2026-04-09',
  total: '13320000',
  outstanding: '13320000',
  estimated_pph23: '240000',
  discount: '100000',
};
const other: OpenInvoice = {
  kind: 'OPENING_RECEIVABLE',
  id: '0190f1d2-0000-7000-8000-00000000d101',
  number: 'INV-2025/0412',
  invoice_date: '2025-11-20',
  due_date: '2025-12-20',
  total: '700000',
  outstanding: '400000',
  estimated_pph23: '0',
  discount: '0',
};

function serveReceiptForm(open: readonly OpenInvoice[] = [other, source]) {
  return [
    http.get('/api/v1/customer-payments/form-options', ({ response }) =>
      response(200).json(formOptions),
    ),
    http.get('/api/v1/customer-payments/open-invoices', ({ request, response }) => {
      const customerId = new URL(request.url).searchParams.get('customer_id');
      return response(200).json({ items: customerId === sinar.id ? [...open] : [] });
    }),
    http.get('/api/v1/customers/{customerId}/credit', ({ response }) =>
      response(200).json({ currency: idr, available: '0', sources: [] }),
    ),
  ];
}

async function openFromInvoice(invoice: SalesInvoice, open?: readonly OpenInvoice[]) {
  server.use(signedInAs(admin), serveInvoice(invoice), ...serveReceiptForm(open));
  const user = userEvent.setup();
  renderApp(`/sales/customer-payments/new?sales_invoice_id=${invoiceId}`);
  await screen.findByRole('form', { name: text.newTitle });
  return user;
}

function lineField(label: string, line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(label, line) });
}

function sourceLink(): HTMLElement {
  return screen.getByRole('link', { name: text.openSource });
}

function invoiceOf(line: number): HTMLElement {
  return screen.getByLabelText(shared.inLine(text.invoiceLabel, line));
}

describe('Form Penerimaan Pelanggan yang dibuka dari Faktur Penjualan', () => {
  it('terisi Pelanggan dan faktur itu dengan diskon dan perkiraan PPh 23-nya, Tunai masih kosong', async () => {
    let saved: CustomerPaymentInput | undefined;
    const draft = customerPayment.draft();
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    server.use(
      http.post('/api/v1/customer-payments', async ({ request, response }) => {
        saved = await request.json();
        return response(201).json(draft);
      }),
      http.get('/api/v1/customer-payments/{customerPaymentId}', ({ response }) =>
        response(200).json(draft),
      ),
    );

    // 13.320.000 less the PPh 23 of 240.000 and the discount of 100.000.
    expect(screen.getByText(text.sourceFilled(source.number, '12.980.000,00'))).toBeInTheDocument();
    expect(sourceLink()).toHaveAttribute('href', `/sales/invoices/${invoiceId}`);
    expect(screen.getByTitle(shared.refLabel(sinar.code, sinar.name))).toBeInTheDocument();
    expect(invoiceOf(1)).toHaveTextContent(source.number);
    expect(lineField(text.discountLabel, 1)).toHaveValue('100.000,00');
    expect(lineField(text.pph23Label, 1)).toHaveValue('240.000,00');
    expect(lineField(text.cashLabel, 1)).toHaveValue('');
    expect(screen.getByRole('textbox', { name: text.cashReceivedLabel })).toHaveValue('');
    expect(
      screen.queryByRole('textbox', { name: shared.inLine(text.cashLabel, 2) }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: text.cashAccountLabel }));
    await user.click(await screen.findByTitle(shared.refLabel(bcaRef.code, bcaRef.name)));
    await user.type(lineField(text.cashLabel, 1), '12980000');
    await user.type(screen.getByRole('textbox', { name: text.cashReceivedLabel }), '12980000');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(saved).toBeDefined();
    });
    expect(saved).toMatchObject({
      customer_id: sinar.id,
      allocations: [
        {
          invoice_kind: 'SALES_INVOICE',
          invoice_id: invoiceId,
          cash: '12980000',
          discount: '100000',
          pph23_withheld: '240000',
        },
      ],
    });
  });

  it.each([
    [
      'sudah lunas',
      salesInvoice.posted({ settlement: { ...unpaid, outstanding: '0', status: 'PAID' } }),
      text.sourcePaid('INV/2026/03/0001'),
    ],
    ['sudah dibatalkan', salesInvoice.voided(), text.sourceVoided('INV/2026/03/0001')],
    // Only an address typed or kept from before reaches these two.
    ['belum diposting', salesInvoice.submitted(), text.sourceNotPosted('DRAFT-0001')],
    [
      'bertanggal sesudah hari ini',
      salesInvoice.posted({ invoice_date: '2999-01-31', settlement: unpaid }),
      text.sourceDatedAhead('INV/2026/03/0001', '31 Jan 2999'),
    ],
  ])('menjelaskan faktur yang %s tanpa mengisi alokasi', async (_, invoice, explanation) => {
    await openFromInvoice(invoice, [other]);

    expect(screen.getByText(explanation)).toBeInTheDocument();
    expect(sourceLink()).toHaveAttribute('href', `/sales/invoices/${invoiceId}`);
    expect(screen.getByTitle(shared.refLabel(sinar.code, sinar.name))).toBeInTheDocument();
    expect(
      screen.queryByRole('textbox', { name: shared.inLine(text.cashLabel, 1) }),
    ).not.toBeInTheDocument();
  });

  it('tidak mengisi Pelanggan yang sudah nonaktif, dan menjelaskannya', async () => {
    const retired = { ...sinar, id: '0190f1d2-0000-7000-8000-00000000c999', name: 'PT Lama' };
    await openFromInvoice(salesInvoice.posted({ customer: retired, settlement: unpaid }));

    expect(
      screen.getByText(text.sourceInactiveCustomer('INV/2026/03/0001', 'PT Lama')),
    ).toBeInTheDocument();
    expect(
      screen.queryByTitle(shared.refLabel(retired.code, retired.name)),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('textbox', { name: shared.inLine(text.cashLabel, 1) }),
    ).not.toBeInTheDocument();
  });

  it('masih bisa ditambah faktur lain dari Pelanggan yang sama', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));

    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await user.click(screen.getByRole('combobox', { name: shared.inLine(text.invoiceLabel, 2) }));
    await user.click(
      await screen.findByTitle(
        text.openInvoiceOption(other.number, text.invoiceKind[other.kind], '400.000,00'),
      ),
    );

    expect(invoiceOf(1)).toHaveTextContent(source.number);
    expect(invoiceOf(2)).toHaveTextContent(other.number);
  });

  it.each([
    ['fakturnya', '/api/v1/sales-invoices/{salesInvoiceId}', text.sourceLoadFailed],
    [
      'daftar faktur terbukanya',
      '/api/v1/customer-payments/open-invoices',
      text.openInvoicesFailed,
    ],
  ] as const)('menawarkan Coba lagi bila %s gagal dimuat', async (_, path, failed) => {
    let failing = true;
    server.use(
      signedInAs(admin),
      // Falls through to the handler after it once the failure is over.
      http.get(path, ({ response }) =>
        failing ? response.untyped(new HttpResponse(null, { status: 500 })) : undefined,
      ),
      serveInvoice(salesInvoice.posted({ settlement: unpaid })),
      ...serveReceiptForm(),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-payments/new?sales_invoice_id=${invoiceId}`);
    expect(await screen.findByText(failed)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: shared.save })).not.toBeInTheDocument();

    failing = false;
    await user.click(retryButton());

    expect(await screen.findByRole('form', { name: text.newTitle })).toBeInTheDocument();
    expect(invoiceOf(1)).toHaveTextContent(source.number);
  });

  it('tidak menawarkan Coba lagi untuk faktur yang tidak ditemukan', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(404).json({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          code: 'NOT_FOUND',
        }),
      ),
      ...serveReceiptForm(),
    );
    renderApp(`/sales/customer-payments/new?sales_invoice_id=${invoiceId}`);

    expect(await screen.findByText(text.sourceNotFound)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.retry })).not.toBeInTheDocument();
  });

  it('tidak menyebut gagal dimuat untuk kegagalan sebelum form dibuka yang sedang dimuat ulang', async () => {
    const posted = salesInvoice.posted({ settlement: unpaid });
    server.use(signedInAs(admin), serveInvoice(posted), ...serveReceiptForm());
    const user = userEvent.setup();
    const { queryClient } = renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('link', { name: text.createFromInvoice });
    server.use(
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
    );
    await reconnectAndSettle(queryClient);
    const again = deferred();
    server.use(
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', async ({ response }) => {
        await again.promise;
        return response(200).json(posted);
      }),
    );

    await user.click(screen.getByRole('link', { name: text.createFromInvoice }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customer-payments/new');
    });
    expect(screen.queryByText(text.sourceLoadFailed)).not.toBeInTheDocument();
    again.resolve();
    expect(await screen.findByRole('form', { name: text.newTitle })).toBeInTheDocument();
  });
});
