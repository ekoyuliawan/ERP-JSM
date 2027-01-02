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
import { cycleText, customerPayments, salesInvoices } from '../lib/sourceDocuments';
import { admin, salesInvoiceReader, signedInAs } from '../test/auth';
import { customerDeposit, customerPayment, salesInvoice } from '../test/documents';
import { typeDate } from '../test/date';
import { deferred } from '../test/deferred';
import { bcaRef, idr, sinar } from '../test/fixtures';
import { reconnectAndSettle } from '../test/reconnect';
import { renderApp } from '../test/renderApp';
import { retryButton } from '../test/retryButton';
import { http, server } from '../test/server';
import { expectNoQuestion } from '../test/unsavedChanges';

const text = messages.customerPayments;
const shared = messages.documentForm;
const invoiceCycle = cycleText(salesInvoices);
const invoiceId = salesInvoice.draft().id;

const unpaid: Settlement = {
  outstanding: '13320000',
  status: 'UNPAID',
  payments: [],
  credit_notes: [],
  pending_payments: [],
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
  pending_payments: [],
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
  pending_payments: [],
};

function serveReceiptForm(
  open: readonly OpenInvoice[] = [other, source],
  payer: typeof sinar = sinar,
) {
  return [
    http.get('/api/v1/customer-payments/form-options', ({ response }) =>
      response(200).json({ ...formOptions, customers: [payer] }),
    ),
    http.get('/api/v1/customer-payments/open-invoices', ({ request, response }) => {
      const customerId = new URL(request.url).searchParams.get('customer_id');
      return response(200).json({ items: customerId === payer.id ? [...open] : [] });
    }),
    http.get('/api/v1/customers/{customerId}/credit', ({ response }) =>
      response(200).json({ currency: idr, available: '0', sources: [], pending_refunds: [] }),
    ),
  ];
}

async function openFromInvoice(
  invoice: SalesInvoice,
  open?: readonly OpenInvoice[],
  payer?: typeof sinar,
) {
  server.use(signedInAs(admin), serveInvoice(invoice), ...serveReceiptForm(open, payer));
  const user = userEvent.setup();
  renderApp(`/sales/customer-payments/new?sales_invoice_id=${invoiceId}`);
  await screen.findByRole('form', { name: text.newTitle });
  return user;
}

function lineField(label: string, line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(label, line) });
}

function receivedField(): HTMLElement {
  return screen.getByRole('textbox', { name: text.cashReceivedLabel });
}

function figure(label: string): string | null {
  return screen.getByLabelText(label).textContent;
}

function sourceLink(): HTMLElement {
  return screen.getByRole('link', { name: text.openSource });
}

function invoiceOf(line: number): HTMLElement {
  return screen.getByLabelText(shared.inLine(text.invoiceLabel, line));
}

function checkOf(number: string): HTMLElement {
  return screen.getByRole('checkbox', { name: text.pickLabel(number) });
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
    expect(invoiceOf(2)).toHaveTextContent(source.number);
    expect(lineField(text.discountLabel, 2)).toHaveValue('100.000,00');
    expect(lineField(text.pph23Label, 2)).toHaveValue('240.000,00');
    expect(lineField(text.cashLabel, 2)).toHaveValue('');
    expect(screen.getByRole('textbox', { name: text.cashReceivedLabel })).toHaveValue('');
    // The older invoice is listed too, not checked.
    expect(checkOf(source.number)).toBeChecked();
    expect(checkOf(other.number)).not.toBeChecked();

    await user.click(screen.getByRole('combobox', { name: text.cashAccountLabel }));
    await user.click(await screen.findByTitle(shared.refLabel(bcaRef.code, bcaRef.name)));
    await user.type(lineField(text.cashLabel, 2), '12980000');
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
    ['kurang dari sisa', '5000000', '5.000.000,00', '0,00'],
    ['sama dengan sisa', '12980000', '12.980.000,00', '0,00'],
    ['lebih dari sisa', '13000000', '12.980.000,00', '20.000,00'],
  ])('mengisi Tunai baris dari Tunai diterima yang %s', async (_, received, cash, overpayment) => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));

    await user.type(receivedField(), received);

    expect(lineField(text.cashLabel, 2)).toHaveValue(cash);
    expect(figure(text.overpaymentLabel)).toBe(overpayment);
  });

  it('mengosongkan Diskon pelunasan selama Tunai diterima tidak melunasi fakturnya, dan mengisinya lagi saat cukup', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    const retype = async (amount: string) => {
      await user.clear(receivedField());
      await user.type(receivedField(), amount);
      await user.tab();
    };

    await retype('12979999');
    expect(lineField(text.discountLabel, 2)).toHaveValue('');
    expect(lineField(text.cashLabel, 2)).toHaveValue('12.979.999,00');

    await retype('12980000');
    expect(lineField(text.discountLabel, 2)).toHaveValue('100.000,00');
    expect(lineField(text.cashLabel, 2)).toHaveValue('12.980.000,00');

    await retype('5000000');
    expect(lineField(text.discountLabel, 2)).toHaveValue('');
    // More than it takes: the discount comes back, and the rest is Lebih bayar.
    await retype('13000000');
    expect(lineField(text.discountLabel, 2)).toHaveValue('100.000,00');
    expect(lineField(text.cashLabel, 2)).toHaveValue('12.980.000,00');
    expect(figure(text.overpaymentLabel)).toBe('20.000,00');
  });

  it('mengosongkan diskon sesudah tanggal melewati batas diskon dan Tunai diterima dikurangi', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    server.use(...serveReceiptForm([{ ...source, discount: '0' }]));
    await typeDate(user, screen.getByLabelText(text.dateLabel), '01/07/2026');
    await screen.findByText(text.discountDiffers('0,00'));

    await user.type(receivedField(), '5000000');
    await user.tab();

    expect(lineField(text.discountLabel, 1)).toHaveValue('');
    expect(lineField(text.cashLabel, 1)).toHaveValue('5.000.000,00');
  });

  it('menyimpan diskon yang terisi lagi beserta Tunai barisnya saat Ctrl+S ditekan di Tunai diterima', async () => {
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
    await user.click(screen.getByRole('combobox', { name: text.cashAccountLabel }));
    await user.click(await screen.findByTitle(shared.refLabel(bcaRef.code, bcaRef.name)));
    await user.type(receivedField(), '5000000');
    await user.tab();

    await user.clear(receivedField());
    await user.type(receivedField(), '13000000');
    await user.keyboard('{Control>}s{/Control}');

    await waitFor(() => {
      expect(saved).toBeDefined();
    });
    expect(saved?.allocations).toMatchObject([{ cash: '12980000', discount: '100000' }]);
  });

  it('tidak memberi diskon pada faktur asal yang dicentang lagi saat Tunai diterima tidak melunasinya', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    await user.type(receivedField(), '5000000');
    await user.tab();

    await user.click(checkOf(source.number));
    await user.click(checkOf(source.number));

    expect(lineField(text.cashLabel, 2)).toHaveValue('5.000.000,00');
    expect(lineField(text.discountLabel, 2)).toHaveValue('');
  });

  it('menghitung ulang Tunai baris saat Diskon pelunasan, PPh 23, dan Kredit dipakai diubah', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    await user.type(receivedField(), '13320000');

    await user.clear(lineField(text.discountLabel, 2));
    expect(lineField(text.cashLabel, 2)).toHaveValue('13.080.000,00');
    await user.clear(lineField(text.pph23Label, 2));
    expect(lineField(text.cashLabel, 2)).toHaveValue('13.320.000,00');
    await user.type(lineField(text.creditUsedLabel, 2), '1000000');
    expect(lineField(text.cashLabel, 2)).toHaveValue('12.320.000,00');
    // Potongan that pass the sisa faktur leave no Tunai, not a negative one.
    await user.type(lineField(text.creditUsedLabel, 2), '00');
    expect(lineField(text.cashLabel, 2)).toHaveValue('0,00');
    await user.clear(receivedField());
    expect(lineField(text.cashLabel, 2)).toHaveValue('');
  });

  it('tidak menimpa Tunai baris yang diketik sendiri', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    await user.type(receivedField(), '5000000');

    await user.clear(lineField(text.cashLabel, 2));
    await user.type(lineField(text.cashLabel, 2), '4000000');
    await user.clear(receivedField());
    await user.type(receivedField(), '6000000');
    await user.clear(lineField(text.discountLabel, 2));

    expect(lineField(text.cashLabel, 2)).toHaveValue('4.000.000,00');
  });

  it('berhenti mengisi Tunai baris begitu baris lain dicentang, juga sesudah baris itu dilepas', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    await user.type(receivedField(), '5000000');

    await user.click(checkOf(other.number));
    await user.click(checkOf(other.number));
    await user.clear(receivedField());
    await user.type(receivedField(), '6000000');

    expect(lineField(text.cashLabel, 2)).toHaveValue('5.000.000,00');
  });

  it('mengisi dari yang terlama menurut jatuh tempo, tanpa Tunai baris yang diubah sesudahnya', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    await user.type(receivedField(), '500000');

    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));

    expect(invoiceOf(1)).toHaveTextContent(other.number);
    expect(lineField(text.cashLabel, 1)).toHaveValue('400.000,00');
    expect(lineField(text.cashLabel, 2)).toHaveValue('100.000,00');
    await user.clear(receivedField());
    await user.type(receivedField(), '6000000');
    expect(lineField(text.cashLabel, 1)).toHaveValue('400.000,00');
    expect(lineField(text.cashLabel, 2)).toHaveValue('100.000,00');
  });

  it('tidak mengubah Tunai baris ketika sisa faktur dimuat ulang sesudah Ajukan ditolak', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    await user.click(screen.getByRole('combobox', { name: text.cashAccountLabel }));
    await user.click(await screen.findByTitle(shared.refLabel(bcaRef.code, bcaRef.name)));
    await user.type(receivedField(), '12980000');
    const draft = customerPayment.draft();
    server.use(
      http.post('/api/v1/customer-payments', ({ response }) => response(201).json(draft)),
      http.post('/api/v1/customer-payments/{customerPaymentId}/submit', ({ response }) => {
        // Someone else's receipt took part of the invoice meanwhile.
        server.use(...serveReceiptForm([{ ...source, outstanding: '10000000' }]));
        return response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [
            { field: 'allocations.0.cash', code: 'VALIDATION_FAILED', message: 'Melebihi sisa' },
          ],
        });
      }),
    );

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    await waitFor(() => {
      expect(screen.getByLabelText(shared.inLine(text.outstandingLabel, 1))).toHaveTextContent(
        '10.000.000,00',
      );
    });
    // The other invoice is no longer open, so the invoice is the first row.
    expect(lineField(text.cashLabel, 1)).toHaveValue('12.980.000,00');
    expect(screen.getByText('Melebihi sisa')).toBeInTheDocument();
  });

  it('menghitung ulang Tunai baris menurut sisa faktur pada Tanggal penerimaan yang diganti', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    await user.type(receivedField(), '12980000');
    server.use(...serveReceiptForm([{ ...source, outstanding: '10000000' }]));

    await typeDate(user, screen.getByLabelText(text.dateLabel), '01/07/2026');

    await waitFor(() => {
      // 10.000.000 less the PPh 23 of 240.000 and the discount of 100.000.
      expect(lineField(text.cashLabel, 1)).toHaveValue('9.660.000,00');
    });
  });

  it('mengisi lagi Tunai baris faktur asal yang dilepas lalu dicentang lagi', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    await user.type(receivedField(), '5000000');

    await user.click(checkOf(source.number));
    await user.click(checkOf(source.number));

    await waitFor(() => {
      expect(lineField(text.cashLabel, 2)).toHaveValue('5.000.000,00');
    });
  });

  it('tidak menimpa Tunai yang diketik di baris faktur asal yang sudah dilepas', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    await user.type(receivedField(), '5000000');
    await user.click(checkOf(source.number));

    await user.type(lineField(text.cashLabel, 2), '250000');
    await user.tab();

    expect(lineField(text.cashLabel, 2)).toHaveValue('250.000,00');
  });

  it('menghapus galat Tunai baris yang kosong begitu Tunai diterima mengisinya', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    await user.click(screen.getByRole('button', { name: shared.save }));
    expect(await screen.findByText(text.cashRequired)).toBeInTheDocument();

    await user.type(receivedField(), '5000000');

    await waitFor(() => {
      expect(screen.queryByText(text.cashRequired)).not.toBeInTheDocument();
    });
  });

  it('membuka form dengan fokus di Rekening Kas/Bank, isian wajib pertama yang masih kosong', async () => {
    await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));

    expect(screen.getByRole('combobox', { name: text.cashAccountLabel })).toHaveFocus();
  });

  it('kembali ke faktur asal lewat Batal, tanpa bertanya bila belum ada yang diketik', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));
    const cancel = screen.getByRole('link', { name: cycleText(customerPayments).cancel });
    expect(cancel).toHaveAttribute('href', `/sales/invoices/${invoiceId}`);

    await user.click(cancel);

    expect(
      await screen.findByRole('heading', { name: invoiceCycle.detailTitle('INV/2026/03/0001') }),
    ).toBeInTheDocument();
    expectNoQuestion();
  });

  it.each([
    ['fakturnya', '/api/v1/sales-invoices/{salesInvoiceId}'],
    ['daftar faktur terbukanya', '/api/v1/customer-payments/open-invoices'],
    ['pilihan formnya', '/api/v1/customer-payments/form-options'],
  ] as const)('menaut kembali ke faktur asal bila %s gagal dimuat', async (_, path) => {
    server.use(
      signedInAs(admin),
      http.get(path, ({ response }) => response.untyped(new HttpResponse(null, { status: 500 }))),
      serveInvoice(salesInvoice.posted({ settlement: unpaid })),
      ...serveReceiptForm(),
    );
    renderApp(`/sales/customer-payments/new?sales_invoice_id=${invoiceId}`);

    expect(await screen.findByRole('link', { name: text.backToSource })).toHaveAttribute(
      'href',
      `/sales/invoices/${invoiceId}`,
    );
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
    // What is still open is listed, with nothing checked.
    expect(screen.queryAllByRole('checkbox', { checked: true })).toEqual([]);
  });

  it('mengisi Pelanggan nonaktif yang masih ditawarkan beserta fakturnya', async () => {
    // Deactivated but still owing, so the server offers it like any other (issue 481).
    const retired = { ...sinar, id: '0190f1d2-0000-7000-8000-00000000c999', name: 'PT Lama' };
    await openFromInvoice(
      salesInvoice.posted({ customer: retired, settlement: unpaid }),
      undefined,
      retired,
    );

    expect(screen.getByTitle(shared.refLabel(retired.code, retired.name))).toBeInTheDocument();
    expect(lineField(text.cashLabel, 2)).toBeInTheDocument();
  });

  it('masih bisa dicentang faktur lain dari Pelanggan yang sama', async () => {
    const user = await openFromInvoice(salesInvoice.posted({ settlement: unpaid }));

    await user.click(checkOf(other.number));

    expect(checkOf(source.number)).toBeChecked();
    expect(checkOf(other.number)).toBeChecked();
    expect(lineField(text.cashLabel, 1)).toHaveValue('400.000,00');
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
    expect(invoiceOf(2)).toHaveTextContent(source.number);
  });

  it('menawarkan jalan kembali ke fakturnya bila pilihan form gagal dimuat, dan mengisi form sesudah Coba lagi', async () => {
    let failing = true;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/customer-payments/form-options', ({ response }) =>
        failing ? response.untyped(new HttpResponse(null, { status: 500 })) : undefined,
      ),
      serveInvoice(salesInvoice.posted({ settlement: unpaid })),
      ...serveReceiptForm(),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-payments/new?sales_invoice_id=${invoiceId}`);
    expect(await screen.findByText(text.optionsFailed)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: text.backToSource })).toHaveAttribute(
      'href',
      `/sales/invoices/${invoiceId}`,
    );

    failing = false;
    await user.click(retryButton());

    expect(await screen.findByRole('form', { name: text.newTitle })).toBeInTheDocument();
    expect(invoiceOf(2)).toHaveTextContent(source.number);
  });

  it('tidak mengubah pemberitahuan faktur asal saat pilihan form dimuat ulang sesudah simpan ditolak', async () => {
    let refused = false;
    server.use(
      signedInAs(admin),
      // The Pelanggan is deactivated by the time the choices are loaded again.
      http.get('/api/v1/customer-payments/form-options', ({ response }) =>
        refused ? response(200).json({ ...formOptions, customers: [] }) : undefined,
      ),
      http.post('/api/v1/customer-payments', ({ response }) => {
        refused = true;
        return response.untyped(new HttpResponse(null, { status: 500 }));
      }),
      serveInvoice(salesInvoice.posted({ settlement: unpaid })),
      ...serveReceiptForm(),
    );
    const user = userEvent.setup();
    const { queryClient } = renderApp(`/sales/customer-payments/new?sales_invoice_id=${invoiceId}`);
    await screen.findByRole('form', { name: text.newTitle });
    const said = sourceLink().closest('[role="alert"]')?.textContent;
    await user.click(screen.getByRole('combobox', { name: text.cashAccountLabel }));
    await user.click(await screen.findByTitle(shared.refLabel(bcaRef.code, bcaRef.name)));
    await user.type(receivedField(), '12980000');

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.saveFailed)).toBeInTheDocument();
    await waitFor(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    expect(said).toBeTruthy();
    expect(sourceLink().closest('[role="alert"]')).toHaveTextContent(said ?? '');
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
    // A link back to an invoice that is not there would be a dead end.
    expect(
      screen.getByRole('link', { name: cycleText(customerPayments).backToList }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: text.backToSource })).not.toBeInTheDocument();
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

describe('Form Penerimaan Pelanggan yang dibuka dari Uang Muka Pelanggan', () => {
  it('terisi Pelanggan dan uang muka itu, tanpa diskon pelunasan', async () => {
    const posted = customerDeposit.posted({ settlement: unpaid });
    const bill: OpenInvoice = {
      ...source,
      kind: 'CUSTOMER_DEPOSIT',
      id: posted.id,
      number: 'UMP/2026/03/0001',
      discount: '0',
    };
    server.use(
      signedInAs(admin),
      http.get('/api/v1/customer-deposits/{customerDepositId}', ({ response }) =>
        response(200).json(posted),
      ),
      ...serveReceiptForm([bill]),
    );
    renderApp(`/sales/customer-payments/new?customer_deposit_id=${posted.id}`);
    await screen.findByRole('form', { name: text.newTitle });

    const fromDeposit = text.fromCustomerDeposit;
    expect(
      await screen.findByText(fromDeposit.sourceFilled(bill.number, '13.080.000,00')),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: fromDeposit.openSource })).toHaveAttribute(
      'href',
      `/sales/deposits/${posted.id}`,
    );
    expect(invoiceOf(1)).toHaveTextContent(bill.number);
    expect(lineField(text.pph23Label, 1)).toHaveValue('240.000,00');
  });
});
