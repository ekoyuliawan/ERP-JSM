import { screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type {
  CustomerCredit,
  CustomerPayment,
  CustomerPaymentFormOptions,
  CustomerPaymentInput,
  ErrorCode,
  OpenInvoice,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, customerPayments } from '../lib/sourceDocuments';
import { listenToRegions, pastTypingPause } from '../test/announced';
import { typeDate } from '../test/date';
import { admin, salesInvoiceReader, signedInAs } from '../test/auth';
import { deferred } from '../test/deferred';
import { customerPayment } from '../test/documents';
import { bcaRef, budi, idr, kasKecilRef, sinar } from '../test/fixtures';
import { expectSilentOutputs } from '../test/readValues';
import { queryKeys } from '../lib/queryKeys';
import { renderApp } from '../test/renderApp';
import { retryButton } from '../test/retryButton';
import { http, server } from '../test/server';
import {
  expectNoQuestion,
  unloadPrevented,
  unsavedQuestion,
  visitAmounts,
} from '../test/unsavedChanges';

const text = messages.customerPayments;
const shared = messages.documentForm;
const cycle = cycleText(customerPayments);
const checks = messages.documentChecks;

const formOptions: CustomerPaymentFormOptions = {
  currency: idr,
  customers: [budi, sinar],
  cash_accounts: [bcaRef, kasKecilRef],
};
const documentId = customerPayment.draft().id;

/** Sinar's open invoices on 10 Desember 2026, the oldest due date first, as the server lists them. */
const oldInvoice: OpenInvoice = {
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
const salesInvoice: OpenInvoice = {
  kind: 'SALES_INVOICE',
  id: '0190f1d2-0000-7000-8000-00000000a001',
  number: 'INV/2026/12/0001',
  invoice_date: '2026-12-01',
  due_date: '2026-12-31',
  total: '1000000',
  outstanding: '1000000',
  estimated_pph23: '0',
  discount: '0',
  pending_payments: [],
};

/** What the server was asked for the open invoices, newest last. */
interface OpenInvoiceQuery {
  customer_id: string;
  date: string;
}

function serveOpenInvoices(
  asked: OpenInvoiceQuery[] = [],
  invoices: readonly OpenInvoice[] = [oldInvoice, salesInvoice],
) {
  return http.get('/api/v1/customer-payments/open-invoices', ({ request, response }) => {
    const query = new URL(request.url).searchParams;
    const customerId = query.get('customer_id') ?? '';
    asked.push({ customer_id: customerId, date: query.get('date') ?? '' });
    return response(200).json({ items: customerId === sinar.id ? [...invoices] : [] });
  });
}

const serveOptions = http.get('/api/v1/customer-payments/form-options', ({ response }) =>
  response(200).json(formOptions),
);

function serveDocument(current: CustomerPayment) {
  return http.get('/api/v1/customer-payments/{customerPaymentId}', ({ response }) =>
    response(200).json(current),
  );
}

type User = ReturnType<typeof userEvent.setup>;

function cashOf(line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(text.cashLabel, line) });
}

function pph23Of(line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(text.pph23Label, line) });
}

function discountOf(line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(text.discountLabel, line) });
}

function creditOf(line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(text.creditUsedLabel, line) });
}

/** Sinar's Kredit Pelanggan: 400.000 left of the 500.000 that PP/BCA/2026/11/0003 overpaid. */
const sinarCredit: CustomerCredit = {
  currency: idr,
  available: '400000',
  pending_refunds: [],
  sources: [
    {
      kind: 'CUSTOMER_PAYMENT',
      document_id: '0190f1d2-0000-7000-8000-00000000f301',
      number: 'PP/BCA/2026/11/0003',
      document_date: '2026-11-28',
      amount: '500000',
      used: '100000',
      available: '400000',
      uses: [
        {
          kind: 'CUSTOMER_PAYMENT',
          document_id: '0190f1d2-0000-7000-8000-00000000f302',
          number: 'PP/BCA/2026/12/0001',
          amount: '100000',
        },
      ],
    },
  ],
};

/** The credit a payment dated `date` can draw: the sources dated no later; every source without a date. */
function serveCredit(credit: CustomerCredit = sinarCredit, asked: string[] = []) {
  return http.get('/api/v1/customers/{customerId}/credit', ({ params, request, response }) => {
    const date = new URL(request.url).searchParams.get('date');
    asked.push(date ?? '');
    if (params.customerId !== sinar.id) {
      return response(200).json({
        currency: idr,
        available: '0',
        sources: [],
        pending_refunds: [],
      });
    }
    const sources = credit.sources.filter(
      (source) => date === null || source.document_date <= date,
    );
    const available = sources.reduce((sum, source) => sum + Number(source.available), 0);
    return response(200).json({ ...credit, available: String(available), sources });
  });
}

/** The cell of the invoice chosen on a row: its number, the rest said on hover and to a reader. */
function invoiceOf(line: number): HTMLElement {
  return screen.getByLabelText(shared.inLine(text.invoiceLabel, line));
}

function outstandingOf(line: number): HTMLElement | null {
  return screen.queryByLabelText(shared.inLine(text.outstandingLabel, line));
}

function expectInvoice(line: number, number: string, kind: string, due: string): void {
  expect(invoiceOf(line)).toHaveTextContent(number);
  const details = `${kind}, ${text.dueDateLabel} ${due}`;
  expect(invoiceOf(line)).toHaveAccessibleDescription(details);
  expect(invoiceOf(line)).toHaveAttribute(
    'title',
    `${number} (${kind})${details.slice(kind.length)}`,
  );
}

/** The Tunai diterima field; the bar's figure carries the same caption. */
function cashReceivedField(): HTMLElement {
  return screen.getByRole('textbox', { name: text.cashReceivedLabel });
}

/** The rows checked: the lines that are saved. */
function cashLines(): number {
  return screen
    .queryAllByRole('checkbox', { checked: true })
    .filter((box) => box.getAttribute('aria-label') !== text.pickAllLabel).length;
}

function checkOf(number: string): HTMLElement {
  return screen.getByRole('checkbox', { name: text.pickLabel(number) });
}

/** The open invoices are listed, unchecked, once the server has answered. */
async function listed(number = salesInvoice.number): Promise<HTMLElement> {
  return screen.findByRole('checkbox', { name: text.pickLabel(number) });
}

async function choose(user: User, label: string, option: string) {
  await user.click(screen.getByRole('combobox', { name: label }));
  // Earlier dropdowns stay in the DOM, so the option clicked is the one just opened.
  const options = (await screen.findAllByTitle(option)).filter((element) =>
    element.classList.contains('ant-select-item-option'),
  );
  const target = options.at(-1);
  if (target === undefined) {
    throw new Error(`no option ${option}`);
  }
  await user.click(target);
}

function figure(label: string): string | null {
  return screen.getByLabelText(label).textContent;
}

function rejected(errors: { field: string; code: ErrorCode; message: string }[]) {
  return {
    type: 'about:blank',
    title: 'Unprocessable Entity',
    status: 422,
    code: 'VALIDATION_FAILED' as const,
    errors,
  };
}

async function openNew() {
  const user = userEvent.setup();
  renderApp('/sales/customer-payments/new');
  await screen.findByRole('heading', { name: text.newTitle });
  // The title shows while the form loads; it is in once it can be saved.
  await screen.findByRole('button', { name: shared.save });
  return user;
}

/** Chooses Sinar, the rekening BCA and 10 Desember 2026, as every payment here starts. */
async function startPayment(user: User) {
  await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
  await choose(user, text.cashAccountLabel, shared.refLabel('BCA', 'Bank BCA Operasional'));
  await typeDate(user, screen.getByLabelText(text.dateLabel), '10/12/2026');
}

describe('Form Penerimaan Pelanggan', () => {
  it('memberi tahu di baris bila faktur sudah ada di Penerimaan Pelanggan lain yang diajukan', async () => {
    const claim = {
      customer_payment_id: '0190f1d2-0000-7000-8000-00000000f105',
      draft_code: 'DRAFT-0005',
      approved: true,
      settled: '1000000',
    };
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices([], [oldInvoice, { ...salesInvoice, pending_payments: [claim] }]),
      serveCredit(),
    );
    const user = await openNew();
    await startPayment(user);
    await listed();

    const row = checkOf(salesInvoice.number).closest('tr');
    expect(row).toHaveTextContent(checks.alsoInOne('DRAFT-0005'));
    expect(checkOf(oldInvoice.number).closest('tr')).not.toHaveTextContent('DRAFT-0005');

    await user.click(checkOf(salesInvoice.number));

    const known = `${checks.alsoInLead} DRAFT-0005 ${checks.claimRest(messages.sourceDocument('').approvedLabel, '1.000.000,00')}.`;
    expect(await screen.findByText(`${known} ${text.claims.overOutstanding}`)).toBeInTheDocument();
    expect(invoiceOf(2)).toHaveAccessibleDescription(new RegExp(checks.alsoInOne('DRAFT-0005')));

    // Nothing of its own: the two together no longer exceed what is left.
    await user.clear(cashOf(2));
    await user.type(cashOf(2), '0');
    expect(await screen.findByText(known)).toBeInTheDocument();
  });

  it('menyebut jumlah penerimaan lain di baris bila lebih dari satu', async () => {
    const claim = (no: number) => ({
      customer_payment_id: `0190f1d2-0000-7000-8000-00000000f10${String(no)}`,
      draft_code: `DRAFT-000${String(no)}`,
      approved: false,
      settled: '100000',
    });
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices([], [{ ...salesInvoice, pending_payments: [claim(5), claim(6)] }]),
      serveCredit(),
    );
    const user = await openNew();
    await startPayment(user);
    await listed();

    expect(checkOf(salesInvoice.number).closest('tr')).toHaveTextContent(text.claims.alsoInMany(2));
  });

  // A short window leaves the keys of the lines out of the form: Bantuan names each of them.
  it('menyebut Spasi untuk mencentang baris di panel Bantuan', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = await openNew();
    const keys = messages.shortcuts.form;

    await user.click(screen.getByRole('button', { name: messages.help.title }));

    const form = await screen.findByRole('region', { name: keys.title });
    expect(within(form).getByText(keys.check)).toBeInTheDocument();
    expect(within(form).getByText(keys.spaceKey)).toBeInTheDocument();
  });

  it('memuat faktur terbuka Pelanggan pada tanggal penerimaan, melunasi tiap faktur penuh bila Tunai diterima kosong', async () => {
    const asked: OpenInvoiceQuery[] = [];
    const bodies: CustomerPaymentInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices(asked),
      http.post('/api/v1/customer-payments', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerPayment.draft());
      }),
      serveDocument(customerPayment.draft()),
    );
    const user = await openNew();
    await startPayment(user);

    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));

    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });
    expect(asked.at(-1)).toEqual({ customer_id: sinar.id, date: '2026-12-10' });
    expect(cashOf(1)).toHaveValue('400.000,00');
    expect(cashOf(2)).toHaveValue('1.000.000,00');
    expectInvoice(1, 'INV-2025/0412', text.invoiceKind.OPENING_RECEIVABLE, '20 Des 2025');
    expect(cashReceivedField()).toHaveValue('1.400.000,00');
    expect(figure(text.allocatedLabel)).toBe('1.400.000,00');
    expect(figure(text.overpaymentLabel)).toBe('0,00');
    expectSilentOutputs();

    await user.type(screen.getByLabelText(text.referenceLabel), 'TRF-001');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        customer_id: sinar.id,
        cash_account_id: bcaRef.id,
        document_date: '2026-12-10',
        cash_received: '1400000',
        reference: 'TRF-001',
        allocations: [
          { invoice_kind: 'OPENING_RECEIVABLE', invoice_id: oldInvoice.id, cash: '400000' },
          { invoice_kind: 'SALES_INVOICE', invoice_id: salesInvoice.id, cash: '1000000' },
        ],
      },
    ]);
    expect(window.location.pathname).toBe(`/sales/customer-payments/${documentId}`);
  });

  it('mengisi PPh 23 dipotong dari sisa perkiraan, memperingatkan bila diubah, dan mengirimkannya', async () => {
    const bodies: CustomerPaymentInput[] = [];
    // Sinar withholds: 8.000 is left of the old invoice's estimate and 20.000 of the invoice's.
    const withheldOld: OpenInvoice = { ...oldInvoice, estimated_pph23: '8000' };
    const withheldSales: OpenInvoice = { ...salesInvoice, estimated_pph23: '20000' };
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices([], [withheldOld, withheldSales]),
      http.post('/api/v1/customer-payments', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerPayment.draft());
      }),
      serveDocument(customerPayment.draft()),
    );
    const user = await openNew();
    await startPayment(user);

    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));

    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });
    // The PPh 23 settles part of each invoice, so the Tunai is what is left of it.
    expect(pph23Of(1)).toHaveValue('8.000,00');
    expect(cashOf(1)).toHaveValue('392.000,00');
    expect(pph23Of(2)).toHaveValue('20.000,00');
    expect(cashOf(2)).toHaveValue('980.000,00');
    expect(cashReceivedField()).toHaveValue('1.372.000,00');
    expect(figure(text.pph23TotalLabel)).toBe('28.000,00');
    expect(figure(text.overpaymentLabel)).toBe('0,00');
    await pastTypingPause();
    expect(screen.queryByText(text.pph23Differs('20.000,00'))).not.toBeInTheDocument();

    await user.clear(pph23Of(2));
    await user.type(pph23Of(2), '15000');

    expect(await screen.findByText(text.pph23Differs('20.000,00'))).toBeInTheDocument();
    // None on the first line, whose figure is as estimated.
    expect(screen.getAllByText(/PPh 23 dipotong berbeda/)).toHaveLength(1);
    expect(screen.getByLabelText(shared.inLine(text.remainingAfterLabel, 2))).toHaveTextContent(
      '5.000,00',
    );
    expect(figure(text.pph23TotalLabel)).toBe('23.000,00');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies.at(0)?.allocations).toEqual([
      {
        invoice_kind: 'OPENING_RECEIVABLE',
        invoice_id: oldInvoice.id,
        cash: '392000',
        pph23_withheld: '8000',
      },
      {
        invoice_kind: 'SALES_INVOICE',
        invoice_id: salesInvoice.id,
        cash: '980000',
        pph23_withheld: '15000',
      },
    ]);
  });

  it('mengisi Diskon pelunasan dari faktur terbuka, menyisakan Tunai sesudah PPh 23 dan diskon, dan mengirimkan yang diubah', async () => {
    const bodies: CustomerPaymentInput[] = [];
    // The old invoice has no discount; the Sales Invoice offers 2% of the 1.000.000 it owes, and 20.000 of PPh 23.
    const discounted: OpenInvoice = {
      ...salesInvoice,
      estimated_pph23: '20000',
      discount: '20000',
    };
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices([], [oldInvoice, discounted]),
      http.post('/api/v1/customer-payments', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerPayment.draft());
      }),
      serveDocument(customerPayment.draft()),
    );
    const user = await openNew();
    await startPayment(user);

    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));

    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });
    expect(discountOf(1)).toHaveValue('');
    expect(cashOf(1)).toHaveValue('400.000,00');
    expect(discountOf(2)).toHaveValue('20.000,00');
    expect(pph23Of(2)).toHaveValue('20.000,00');
    // The discount and the PPh 23 settle part of the invoice, so the Tunai is what is left of it.
    expect(cashOf(2)).toHaveValue('960.000,00');
    expect(cashReceivedField()).toHaveValue('1.360.000,00');
    expect(figure(text.discountTotalLabel)).toBe('20.000,00');
    expect(figure(text.overpaymentLabel)).toBe('0,00');

    await user.clear(discountOf(2));
    await user.type(discountOf(2), '10000');

    expect(screen.getByLabelText(shared.inLine(text.remainingAfterLabel, 2))).toHaveTextContent(
      '10.000,00',
    );
    expect(figure(text.discountTotalLabel)).toBe('10.000,00');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies.at(0)?.allocations).toEqual([
      { invoice_kind: 'OPENING_RECEIVABLE', invoice_id: oldInvoice.id, cash: '400000' },
      {
        invoice_kind: 'SALES_INVOICE',
        invoice_id: salesInvoice.id,
        cash: '960000',
        discount: '10000',
        pph23_withheld: '20000',
      },
    ]);
  });

  it('mencentang faktur mengisi Diskon pelunasan, PPh 23 dipotong, dan Tunai sebesar sisanya; melepas centang mengosongkannya', async () => {
    const discounted: OpenInvoice = {
      ...salesInvoice,
      estimated_pph23: '18000',
      discount: '20000',
    };
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices([], [oldInvoice, discounted]));
    const user = await openNew();
    await startPayment(user);

    await user.click(await listed());

    expect(discountOf(2)).toHaveValue('20.000,00');
    expect(pph23Of(2)).toHaveValue('18.000,00');
    expect(cashOf(2)).toHaveValue('962.000,00');
    expectInvoice(2, 'INV/2026/12/0001', text.invoiceKind.SALES_INVOICE, '31 Des 2026');
    expect(outstandingOf(2)).toHaveTextContent('1.000.000,00');
    expect(cashLines()).toBe(1);
    // The checkbox does not fill in the Tunai diterima.
    expect(cashReceivedField()).toHaveValue('');

    await user.click(checkOf(salesInvoice.number));

    expect(cashLines()).toBe(0);
    expect(discountOf(2)).toHaveValue('');
    expect(cashOf(2)).toHaveValue('');
  });

  it('tidak memperingatkan Diskon pelunasan yang terisi otomatis, dan memperingatkan diskon termin 0 begitu Tanggal penerimaan diganti ke sesudah batas harinya', async () => {
    const bodies: CustomerPaymentInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      // Termin 2/10 n/30 atas faktur 1 Desember: diskon 20.000 paling lambat 11 Desember.
      http.get('/api/v1/customer-payments/open-invoices', ({ request, response }) => {
        const date = new URL(request.url).searchParams.get('date') ?? '';
        const discount = date <= '2026-12-11' ? '20000' : '0';
        return response(200).json({ items: [{ ...salesInvoice, discount }] });
      }),
      http.post('/api/v1/customer-payments', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerPayment.draft());
      }),
      serveDocument(customerPayment.draft()),
    );
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(discountOf(1)).toHaveValue('20.000,00');
    });
    await pastTypingPause();
    expect(screen.queryByText(text.discountDiffers('20.000,00'))).not.toBeInTheDocument();

    await typeDate(user, screen.getByLabelText(text.dateLabel), '12/12/2026');

    expect(await screen.findByText(text.discountDiffers('0,00'))).toHaveAttribute('role', 'status');
    expect(discountOf(1)).toHaveValue('20.000,00');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies.at(0)?.allocations).toEqual([
      {
        invoice_kind: 'SALES_INVOICE',
        invoice_id: salesInvoice.id,
        cash: '980000',
        discount: '20000',
      },
    ]);
  });

  it('memperingatkan Diskon pelunasan yang diketik berbeda dari diskon termin, sampai nilainya disamakan', async () => {
    const discounted: OpenInvoice = { ...salesInvoice, discount: '20000' };
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices([], [discounted]));
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(discountOf(1)).toHaveValue('20.000,00');
    });

    await user.clear(discountOf(1));
    await user.type(discountOf(1), '10000');

    expect(await screen.findByText(text.discountDiffers('20.000,00'))).toBeInTheDocument();

    await user.clear(discountOf(1));
    await user.type(discountOf(1), '20000');

    expect(screen.queryByText(text.discountDiffers('20.000,00'))).not.toBeInTheDocument();
  });

  it('memperingatkan diskon termin 0 atas diskon yang diketik pada faktur tanpa diskon termin dan faktur lama', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });
    await pastTypingPause();
    expect(screen.queryByText(text.discountDiffers('0,00'))).not.toBeInTheDocument();

    // Baris 1 faktur lama (Saldo Awal Piutang), baris 2 Faktur Penjualan tanpa diskon termin.
    await user.type(discountOf(1), '5000');
    expect(await screen.findAllByText(text.discountDiffers('0,00'))).toHaveLength(1);

    await user.type(discountOf(2), '5000');
    await waitFor(() => {
      expect(screen.getAllByText(text.discountDiffers('0,00'))).toHaveLength(2);
    });
  });

  it('membandingkan Diskon pelunasan dengan isi otomatisnya: 0 bila diskon termin akan menghabiskan sisa sesudah PPh 23', async () => {
    // Sesudah PPh 23 990.000 tersisa 10.000, kurang dari diskon termin 20.000, sehingga tidak diisi.
    const capped: OpenInvoice = { ...salesInvoice, estimated_pph23: '990000', discount: '20000' };
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices([], [capped]));
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(1);
    });
    expect(discountOf(1)).toHaveValue('');
    await pastTypingPause();
    expect(screen.queryByText(text.discountDiffers('20.000,00'))).not.toBeInTheDocument();

    await user.type(discountOf(1), '5000');

    expect(await screen.findByText(text.discountDiffers('0,00'))).toBeInTheDocument();
  });

  it('meminta Kredit Pelanggan pada tanggal penerimaan: sumber bertanggal sesudahnya tidak ikut tersedia', async () => {
    const asked: string[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices(),
      serveCredit(sinarCredit, asked),
    );
    const user = await openNew();
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    await choose(user, text.cashAccountLabel, shared.refLabel('BCA', 'Bank BCA Operasional'));

    await typeDate(user, screen.getByLabelText(text.dateLabel), '20/11/2026');
    await waitFor(() => {
      expect(figure(text.creditAvailableLabel)).toBe('0,00');
    });
    await typeDate(user, screen.getByLabelText(text.dateLabel), '10/12/2026');
    await waitFor(() => {
      expect(figure(text.creditAvailableLabel)).toBe('400.000,00');
    });
    expect(asked).not.toContain('');
    expect(asked.at(-1)).toBe('2026-12-10');
  });

  it('tidak meminta faktur terbuka maupun Kredit Pelanggan atas ketikan yang bukan tanggal', async () => {
    const invoices: OpenInvoiceQuery[] = [];
    const credits: string[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices(invoices),
      serveCredit(sinarCredit, credits),
    );
    const user = await openNew();
    await startPayment(user);
    await waitFor(() => {
      expect(credits).toContain('2026-12-10');
    });

    await typeDate(user, screen.getByLabelText(text.dateLabel), 'besok');

    expect(screen.getByRole('button', { name: text.fillFromOldest })).toBeDisabled();
    expect(screen.getByText(text.chooseCustomerAndDate)).toBeInTheDocument();
    // A date after it is asked for, so whatever 'besok' would have asked has gone out by then.
    await typeDate(user, screen.getByLabelText(text.dateLabel), '11/12/2026');
    await waitFor(() => {
      expect(credits).toContain('2026-12-11');
    });
    expect(invoices.map(({ date }) => date)).not.toContain('besok');
    expect(credits).not.toContain('besok');
  });

  it('menampilkan Kredit Pelanggan tersedia, memakainya di sebuah baris, dan menandai lebih bayar sebelum Ajukan', async () => {
    const bodies: CustomerPaymentInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices(),
      serveCredit(),
      http.post('/api/v1/customer-payments', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerPayment.draft());
      }),
      serveDocument(customerPayment.draft()),
    );
    const user = await openNew();
    await startPayment(user);

    await waitFor(() => {
      expect(figure(text.creditAvailableLabel)).toBe('400.000,00');
    });
    await pastTypingPause();
    expect(screen.queryByText(/melebihi Total Tunai alokasi/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });

    // 300.000 of the credit settles the sales invoice beside 700.000 of Tunai; 300.000 more Tunai
    // than the rows take is received.
    await user.clear(cashOf(2));
    await user.type(cashOf(2), '700000');
    await user.type(creditOf(2), '300000');
    expect(screen.getByLabelText(shared.inLine(text.remainingAfterLabel, 2))).toHaveTextContent(
      '0,00',
    );
    expect(figure(text.creditUsedTotalLabel)).toBe('300.000,00');
    expect(figure(text.overpaymentLabel)).toBe('300.000,00');
    expect(await screen.findByText(text.overpaymentWarning('300.000,00'))).toBeInTheDocument();
    expect(screen.queryByText(text.creditExceeds('400.000,00'))).not.toBeInTheDocument();

    await user.clear(creditOf(2));
    await user.type(creditOf(2), '500000');
    expect(await screen.findByText(text.creditExceeds('400.000,00'))).toBeInTheDocument();
    // The row pays more than is left as well, which the bar names.
    expect(
      screen.getByText(shared.lineOver(salesInvoice.number, '200.000,00')),
    ).toBeInTheDocument();
    await user.clear(creditOf(2));
    await user.type(creditOf(2), '300000');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies.at(0)?.allocations).toEqual([
      { invoice_kind: 'OPENING_RECEIVABLE', invoice_id: oldInvoice.id, cash: '400000' },
      {
        invoice_kind: 'SALES_INVOICE',
        invoice_id: salesInvoice.id,
        cash: '700000',
        credit_used: '300000',
      },
    ]);
  });

  it('memperingatkan bila Tunai diterima kurang dari Total Tunai alokasi, yang akan ditolak Ajukan', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices(), serveCredit());
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });

    await user.clear(cashReceivedField());
    await user.type(cashReceivedField(), '1000000');

    expect(figure(text.overpaymentLabel)).toBe('0,00');
    expect(await screen.findByText(text.cashShort('400.000,00'))).toBeInTheDocument();
    expect(screen.queryByText(/melebihi Total Tunai alokasi/)).not.toBeInTheDocument();
  });

  it('membacakan peringatan angka sekali sesudah ketikan berhenti, dan menghapusnya seketika saat angkanya benar', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices(), serveCredit());
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });
    const said = listenToRegions();

    await user.clear(cashReceivedField());
    await user.type(cashReceivedField(), '1000000');

    expect(said()).toEqual([]);
    await screen.findByText(text.cashShort('400.000,00'));
    expect(said()).toEqual([text.cashShort('400.000,00')]);

    // 10.000.000 is more than the rows take: the old warning goes at once, the new one waits.
    await user.type(cashReceivedField(), '0');
    expect(screen.queryByText(text.cashShort('400.000,00'))).not.toBeInTheDocument();
    await screen.findByText(text.overpaymentWarning('8.600.000,00'));
    expect(said()).toEqual([text.cashShort('400.000,00'), text.overpaymentWarning('8.600.000,00')]);
  });

  it('mengizinkan Tunai diterima 0 bila baris dilunasi dengan Kredit dipakai', async () => {
    const bodies: CustomerPaymentInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices(),
      serveCredit(),
      http.post('/api/v1/customer-payments', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerPayment.draft());
      }),
      serveDocument(customerPayment.draft()),
    );
    const user = await openNew();
    await startPayment(user);
    await user.type(cashReceivedField(), '0');
    await listed();
    await user.type(cashOf(1), '0');
    await user.type(creditOf(1), '400000');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies.at(0)).toMatchObject({
      cash_received: '0',
      allocations: [{ invoice_id: oldInvoice.id, cash: '0', credit_used: '400000' }],
    });
  });

  it('menampilkan galat server Kredit dipakai pada baris yang disebutnya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices(),
      serveCredit(),
      http.post('/api/v1/customer-payments', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'allocations.0.credit_used',
              code: 'CUSTOMER_CREDIT_INSUFFICIENT',
              message: 'Kredit dipakai melebihi Kredit Pelanggan tersedia',
            },
          ]),
        ),
      ),
    );
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });
    await user.type(creditOf(1), '1');

    await user.click(screen.getByRole('button', { name: shared.save }));

    const error = await screen.findByText('Kredit dipakai melebihi Kredit Pelanggan tersedia');
    expect(creditOf(1)).toHaveAttribute('aria-describedby', error.id);
  });

  it('mengalokasikan Tunai diterima dari jatuh tempo terlama hingga habis, dan hanya memuat faktur yang terjangkau', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());
    const user = await openNew();
    await startPayment(user);
    await user.type(cashReceivedField(), '650000');

    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));

    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });
    expect(cashOf(1)).toHaveValue('400.000,00');
    expect(cashOf(2)).toHaveValue('250.000,00');
    expect(figure(text.overpaymentLabel)).toBe('0,00');
  });

  it('memuat hanya faktur yang terjangkau Tunai diterima yang lebih kecil dari faktur tertua', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());
    const user = await openNew();
    await startPayment(user);
    await user.type(cashReceivedField(), '100000');

    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));

    await waitFor(() => {
      expect(cashLines()).toBe(1);
    });
    expect(cashOf(1)).toHaveValue('100.000,00');
  });

  it('menampilkan semua faktur terbuka tanpa dicentang, dan hanya mengirim yang dicentang', async () => {
    const bodies: CustomerPaymentInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices(),
      http.post('/api/v1/customer-payments', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerPayment.draft());
      }),
      serveDocument(customerPayment.draft()),
    );
    const user = await openNew();
    await startPayment(user);

    expect(await listed()).not.toBeChecked();
    expect(checkOf(oldInvoice.number)).not.toBeChecked();
    expect(screen.queryByRole('button', { name: shared.addLine })).not.toBeInTheDocument();
    expect(screen.getByText(text.openCount(2))).toBeInTheDocument();
    expect(figure(text.outstandingTotalLabel)).toBe('1.400.000,00');
    // A row not checked keeps all that is left of its invoice.
    expect(figure(text.remainingTotalLabel)).toBe('1.400.000,00');

    await user.type(cashReceivedField(), '500000');
    await user.click(checkOf(salesInvoice.number));
    await user.clear(cashOf(2));
    await user.type(cashOf(2), '300000');

    expect(figure(text.allocatedLabel)).toBe('300.000,00');
    expect(figure(text.remainingTotalLabel)).toBe('1.100.000,00');
    // The Tunai diterima that no row settles yet shows as what is left.
    expect(figure(text.overpaymentLabel)).toBe('200.000,00');
    expect(figure(text.settledTotalLabel)).toBe('300.000,00');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies.at(0)?.allocations).toEqual([
      { invoice_kind: 'SALES_INVOICE', invoice_id: salesInvoice.id, cash: '300000' },
    ]);
  });

  it('mencentang semua lewat kepala kolom tanpa mengubah baris yang sudah diisi, lalu melepas semuanya', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());
    const user = await openNew();
    await startPayment(user);
    await listed();
    await user.type(cashOf(2), '300000');
    const all = screen.getByRole('checkbox', { name: text.pickAllLabel });
    expect(all).toBePartiallyChecked();

    await user.click(all);

    expect(cashLines()).toBe(2);
    expect(cashOf(1)).toHaveValue('400.000,00');
    expect(cashOf(2)).toHaveValue('300.000,00');

    await user.click(all);

    expect(cashLines()).toBe(0);
  });

  it('mencari faktur yang belum dicentang di daftar panjang, dengan yang dicentang tetap tampak', async () => {
    const many: OpenInvoice[] = Array.from({ length: 12 }, (_, i) => ({
      ...salesInvoice,
      id: `0190f1d2-0000-7000-8000-0000000b${String(i).padStart(4, '0')}`,
      number: `INV/2026/11/${String(i + 1).padStart(4, '0')}`,
    }));
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices([], many));
    const user = await openNew();
    await startPayment(user);
    await user.click(await listed('INV/2026/11/0001'));

    await user.type(screen.getByRole('searchbox', { name: text.searchLabel }), '11/0012');

    expect(checkOf('INV/2026/11/0001')).toBeChecked();
    expect(checkOf('INV/2026/11/0012')).toBeInTheDocument();
    expect(
      screen.queryByRole('checkbox', { name: text.pickLabel('INV/2026/11/0002') }),
    ).not.toBeInTheDocument();
    // The row keeps its number, and the sums all of the invoices.
    expect(cashOf(12)).toBeInTheDocument();
    expect(screen.getByText(text.openCount(12))).toBeInTheDocument();
  });

  it('tidak menyaring daftar pendek dengan pencarian yang tersisa dari daftar sebelumnya', async () => {
    const many: OpenInvoice[] = Array.from({ length: 12 }, (_, i) => ({
      ...salesInvoice,
      id: `0190f1d2-0000-7000-8000-0000000b${String(i).padStart(4, '0')}`,
      number: `INV/2026/11/${String(i + 1).padStart(4, '0')}`,
    }));
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices([], many));
    const user = await openNew();
    await startPayment(user);
    await listed('INV/2026/11/0001');
    await user.type(screen.getByRole('searchbox', { name: text.searchLabel }), '11/0012');
    server.use(serveOpenInvoices([], [salesInvoice]));

    await typeDate(user, screen.getByLabelText(text.dateLabel), '12/12/2026');

    expect(await listed(salesInvoice.number)).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('menaruh pesan kesalahan tetap pada barisnya sesudah semua faktur dicentang', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());
    const user = await openNew();
    await startPayment(user);
    await user.click(await listed(salesInvoice.number));
    await user.clear(cashOf(2));
    await user.tab();
    expect(await screen.findByText(text.cashRequired)).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: text.pickAllLabel }));

    expect(cashOf(1)).toHaveValue('400.000,00');
    expect(cashOf(1)).not.toHaveAttribute('aria-invalid', 'true');
    expect(cashOf(2)).toHaveAttribute('aria-invalid', 'true');
  });

  it('mengembalikan semua baris beserta isinya sesudah semuanya dilepas lewat kepala kolom', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());
    const user = await openNew();
    await startPayment(user);
    await listed();
    await user.type(cashOf(2), '300000');
    const all = screen.getByRole('checkbox', { name: text.pickAllLabel });
    await user.click(all);
    await user.click(all);
    expect(cashLines()).toBe(0);

    await user.click(screen.getByRole('button', { name: shared.undo }));

    expect(cashLines()).toBe(2);
    expect(cashOf(2)).toHaveValue('300.000,00');
  });

  it('menghitung ulang sisa faktur setelah penerimaan setiap Tunai berubah, merahkan yang melampaui sisa', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });
    const remaining = (line: number) =>
      screen.getByLabelText(shared.inLine(text.remainingAfterLabel, line));
    expect(remaining(1)).toHaveTextContent('0,00');
    expect(remaining(2)).toHaveTextContent('0,00');

    await user.clear(cashOf(2));
    await user.type(cashOf(2), '250000');
    expect(remaining(2)).toHaveTextContent('750.000,00');
    expect(screen.getByText(shared.readyToSubmit)).toBeInTheDocument();
    await user.clear(cashOf(1));
    await user.type(cashOf(1), '500000');

    expect(remaining(1)).toHaveTextContent('-100.000,00');
    expect(within(remaining(1)).getByText('-100.000,00')).toHaveClass('ant-typography-danger');
    expect(remaining(2)).not.toHaveTextContent('-');
    // Ajukan refuses it, so the bar does not call it ready, and names the row.
    expect(screen.queryByText(shared.readyToSubmit)).not.toBeInTheDocument();
    expect(screen.getByText(shared.lineOver('INV-2025/0412', '100.000,00'))).toBeInTheDocument();
    expect(screen.getByText(shared.draftStillSaves)).toBeInTheDocument();
  });

  it('menyebut baris yang dilunasi melebihi sisanya oleh PPh 23, dan menghitung baris lain yang juga lebih', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices(), serveCredit());
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });

    await user.type(pph23Of(1), '240000');

    expect(screen.getByText(shared.lineOver('INV-2025/0412', '240.000,00'))).toBeInTheDocument();
    expect(screen.queryByText(shared.notSubmittable)).not.toBeInTheDocument();

    await user.type(pph23Of(2), '1');

    expect(screen.getByText(shared.lineOver('INV-2025/0412', '240.000,00', 1))).toBeInTheDocument();
  });

  it('menandai faktur yang tidak lagi terbuka dan menahan Ajukan sampai dilepas centangnya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices([], [oldInvoice]),
      serveCredit(),
      serveDocument(customerPayment.draft()),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-payments/${documentId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(await screen.findByText(shared.notOpen)).toHaveClass('ant-typography-danger');
    expect(screen.getByText(shared.lineNotOpen(salesInvoice.number))).toBeInTheDocument();
    expect(screen.queryByText(shared.readyToSubmit)).not.toBeInTheDocument();

    await user.click(checkOf(salesInvoice.number));

    expect(screen.queryByText(shared.lineNotOpen(salesInvoice.number))).not.toBeInTheDocument();
    expect(await screen.findByText(shared.readyToSubmit)).toBeInTheDocument();
  });

  it('menghitung faktur yang tidak lagi terbuka bila lebih dari satu', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices([], []),
      serveCredit(),
      serveDocument(customerPayment.draft()),
    );
    renderApp(`/sales/customer-payments/${documentId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(await screen.findByText(shared.linesNotOpen(2))).toBeInTheDocument();
    // Each row says its own a second later, on a timer of its own.
    await waitFor(() => {
      expect(screen.getAllByText(shared.notOpen)).toHaveLength(2);
    });
  });

  it('menyebut di bilah bawah Tunai diterima yang kurang dan Kredit dipakai yang melebihi', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices(), serveCredit());
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });
    const foot = screen.getByRole('group', { name: shared.barLabel });

    await user.clear(cashReceivedField());
    await user.type(cashReceivedField(), '1300000');

    expect(within(foot).getByText(shared.cashShortOf('100.000,00'))).toBeInTheDocument();

    await user.clear(cashReceivedField());
    await user.type(cashReceivedField(), '1400000');
    await user.clear(cashOf(2));
    await user.type(cashOf(2), '500000');
    await user.type(creditOf(2), '500000');

    expect(within(foot).getByText(shared.creditOver('100.000,00'))).toBeInTheDocument();
  });

  it('tidak menyalin isi baris di atasnya dengan Ctrl+D', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await user.click(cashOf(2));

    await user.keyboard('{Control>}d{/Control}');

    expect(cashOf(2)).toHaveValue('1.000.000,00');
  });

  it('mengosongkan baris bila Pelanggan diganti, dan tidak memuat bila Pelanggan belum dipilih', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());
    const user = await openNew();
    expect(screen.getByRole('button', { name: text.fillFromOldest })).toBeDisabled();
    expect(screen.getByText(text.chooseCustomerAndDate)).toBeInTheDocument();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });

    await choose(user, text.customerLabel, shared.refLabel('BUDI', 'CV Budi'));

    expect(cashLines()).toBe(0);
    expect(await screen.findByText(text.noOpenInvoices)).toBeInTheDocument();
  });

  it('melipat keterangan panjang tentang baris, yang dibuka dan ditutup lewat papan ketik', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());
    const user = await openNew();
    const toggle = screen.getByRole('button', { name: text.linesHelpToggle });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText(text.linesHelp)).not.toBeVisible();
    expect(screen.getByText(text.fillFromOldestHelp)).not.toBeVisible();

    toggle.focus();
    await user.keyboard('{Enter}');

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(text.linesHelp)).toBeVisible();
    expect(screen.getByText(text.fillFromOldestHelp)).toBeVisible();
    await user.keyboard(' ');
    expect(screen.getByText(text.linesHelp)).not.toBeVisible();
  });

  it('membuka form baru dengan fokus di Pelanggan, dan Batal menuju daftar', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());

    await openNew();

    expect(screen.getByRole('combobox', { name: text.customerLabel })).toHaveFocus();
    expect(screen.getByRole('link', { name: cycle.cancel })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/sales\/customer-payments(\?|$)/),
    );
  });

  it('menolak form yang belum lengkap tanpa memanggil server', async () => {
    let posts = 0;
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices(),
      http.post('/api/v1/customer-payments', ({ response }) => {
        posts += 1;
        return response(201).json(customerPayment.draft());
      }),
    );
    const user = await openNew();
    await typeDate(user, screen.getByLabelText(text.dateLabel), '10/12/2026');

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.customerRequired)).toBeInTheDocument();
    expect(screen.getByText(text.cashAccountRequired)).toBeInTheDocument();
    expect(screen.getByText(text.cashReceivedRequired)).toBeInTheDocument();

    await startPayment(user);
    await listed();
    // A potongan typed on a row not checked checks it, its Tunai still to be typed.
    await user.type(discountOf(1), '1');
    await user.type(cashReceivedField(), '0');
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.cashRequired)).toBeInTheDocument();
    expect(posts).toBe(0);
  });

  it('menampilkan galat server pada Tunai baris yang disebutnya dan pada Tunai diterima', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices(),
      http.post('/api/v1/customer-payments', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'allocations.1.cash',
              code: 'VALIDATION_FAILED',
              message: 'Dilunasi 1.000.000 melebihi sisa faktur INV/2026/12/0001, yaitu 600.000',
            },
            {
              field: 'cash_received',
              code: 'VALIDATION_FAILED',
              message: 'Tunai diterima harus sama dengan jumlah Tunai alokasi',
            },
          ]),
        ),
      ),
    );
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });

    await user.click(screen.getByRole('button', { name: shared.save }));

    const lineError = await screen.findByText(
      'Dilunasi 1.000.000 melebihi sisa faktur INV/2026/12/0001, yaitu 600.000',
    );
    expect(cashOf(2)).toHaveAttribute('aria-describedby', lineError.id);
    expect(cashOf(1)).not.toHaveAttribute('aria-describedby');
    expect(
      screen.getByText('Tunai diterima harus sama dengan jumlah Tunai alokasi'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: text.newTitle })).toBeInTheDocument();
  });

  it('memperingatkan Diskon pelunasan Draf tersimpan, kecuali pada baris yang fakturnya tidak ada di daftar faktur terbuka', async () => {
    // Faktur lama Draf tidak ada di daftar tanggal itu, sehingga diskon terminnya tidak diketahui.
    server.use(
      signedInAs(admin),
      serveOptions,
      // The Draf's 600.000 pay off what is left of it, so its term discount is expected.
      serveOpenInvoices([], [{ ...salesInvoice, outstanding: '600000', discount: '20000' }]),
      serveDocument(customerPayment.draft()),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-payments/${documentId}/edit`);
    await screen.findByRole('heading', { name: text.editTitle('DRAFT-0001') });
    await screen.findByRole('button', { name: shared.save });

    expect(await screen.findByText(text.discountDiffers('20.000,00'))).toBeInTheDocument();

    // The old invoice is not in the list, so its term discount is unknown.
    await user.type(discountOf(1), '5000');

    await pastTypingPause();
    expect(screen.queryByText(text.discountDiffers('0,00'))).not.toBeInTheDocument();
  });

  it('menampilkan sisa faktur, sisa sesudah penerimaan, dan peringatan PPh 23 di baris Draf tersimpan, kecuali yang fakturnya tidak ada di daftar', async () => {
    // Faktur lama Draf tidak ada di daftar tanggal itu.
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices([], [{ ...salesInvoice, estimated_pph23: '20000' }]),
      serveDocument(customerPayment.draft()),
    );
    renderApp(`/sales/customer-payments/${documentId}/edit`);

    expect(await screen.findByText(text.pph23Differs('20.000,00'))).toHaveAttribute(
      'role',
      'status',
    );
    expect(outstandingOf(2)).toHaveTextContent('1.000.000,00');
    expect(screen.getByLabelText(shared.inLine(text.remainingAfterLabel, 2))).toHaveTextContent(
      '400.000,00',
    );
    // Still checked, though no longer open.
    expect(checkOf('INV-2025/0412')).toBeChecked();
    expectInvoice(1, 'INV-2025/0412', text.invoiceKind.OPENING_RECEIVABLE, '20 Des 2025');
    expect(outstandingOf(1)).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(shared.inLine(text.remainingAfterLabel, 1)),
    ).not.toBeInTheDocument();
  });

  it('mengambil sisa faktur dan peringatan PPh 23 dari daftar tanggal yang sedang diisi, dan menyembunyikannya selama daftarnya belum atau gagal dimuat', async () => {
    const held = deferred();
    server.use(
      signedInAs(admin),
      serveOptions,
      http.get('/api/v1/customer-payments/open-invoices', async ({ request, response }) => {
        const date = new URL(request.url).searchParams.get('date');
        if (date === '2026-12-12') {
          return response.untyped(new HttpResponse(null, { status: 500 }));
        }
        if (date === '2026-12-11') {
          await held.promise;
          return response(200).json({
            items: [{ ...salesInvoice, outstanding: '900000', estimated_pph23: '18000' }],
          });
        }
        return response(200).json({ items: [{ ...salesInvoice, estimated_pph23: '20000' }] });
      }),
    );
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(1);
    });
    await user.clear(pph23Of(1));
    expect(await screen.findByText(text.pph23Differs('20.000,00'))).toBeInTheDocument();
    const expectNoFigures = () => {
      expect(outstandingOf(1)).not.toBeInTheDocument();
      expect(
        screen.queryByLabelText(shared.inLine(text.remainingAfterLabel, 1)),
      ).not.toBeInTheDocument();
      expect(screen.queryByText(/PPh 23 dipotong berbeda/)).not.toBeInTheDocument();
    };

    await typeDate(user, screen.getByLabelText(text.dateLabel), '11/12/2026');
    expectNoFigures();
    held.resolve();

    expect(await screen.findByText(text.pph23Differs('18.000,00'))).toBeInTheDocument();
    expect(outstandingOf(1)).toHaveTextContent('900.000,00');

    await typeDate(user, screen.getByLabelText(text.dateLabel), '12/12/2026');

    expect(await screen.findByText(text.openInvoicesFailed)).toBeInTheDocument();
    expectNoFigures();
  });

  it('mengubah Draf dari versi yang dibuka, dengan faktur yang sudah dipilih', async () => {
    const updates: { body: CustomerPaymentInput; id: string }[] = [];
    let current = customerPayment.draft();
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices(),
      http.get('/api/v1/customer-payments/{customerPaymentId}', ({ response }) =>
        response(200).json(current),
      ),
      http.put(
        '/api/v1/customer-payments/{customerPaymentId}',
        async ({ request, params, response }) => {
          updates.push({ body: await request.json(), id: params.customerPaymentId });
          current = customerPayment.draft({ version: 4 });
          return response(200).json(current);
        },
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-payments/${documentId}/edit`);
    await screen.findByRole('heading', { name: text.editTitle('DRAFT-0001') });
    await screen.findByRole('button', { name: shared.save });

    expect(screen.getByLabelText(text.dateLabel)).toHaveValue('10 Des 2026');
    expect(cashReceivedField()).toHaveValue('1.000.000,00');
    expect(screen.getByLabelText(text.referenceLabel)).toHaveValue('TRF-001');
    // In due-date order, whatever order they were saved in.
    expect(cashOf(1)).toHaveValue('400.000,00');
    expect(cashOf(2)).toHaveValue('600.000,00');
    expectInvoice(2, 'INV/2026/12/0001', text.invoiceKind.SALES_INVOICE, '31 Des 2026');
    await user.clear(cashOf(2));
    await user.type(cashOf(2), '500000');
    expect(figure(text.overpaymentLabel)).toBe('100.000,00');
    await user.clear(cashReceivedField());
    await user.type(cashReceivedField(), '900000');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(updates).toEqual([
      {
        id: documentId,
        body: {
          customer_id: sinar.id,
          cash_account_id: bcaRef.id,
          document_date: '2026-12-10',
          cash_received: '900000',
          reference: 'TRF-001',
          version: 3,
          allocations: [
            {
              invoice_kind: 'OPENING_RECEIVABLE',
              invoice_id: '0190f1d2-0000-7000-8000-00000000d101',
              cash: '400000',
            },
            {
              invoice_kind: 'SALES_INVOICE',
              invoice_id: '0190f1d2-0000-7000-8000-00000000a001',
              cash: '500000',
            },
          ],
        },
      },
    ]);
  });

  it('tidak membuka form ubah untuk Penerimaan Pelanggan yang bukan Draf, dan menaut ke daftar', async () => {
    server.use(signedInAs(admin), serveOptions, serveDocument(customerPayment.submitted()));
    renderApp(`/sales/customer-payments/${documentId}/edit`);

    expect(await screen.findByText(text.notDraft)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: cycle.backToList })).toHaveAttribute(
      'href',
      '/sales/customer-payments',
    );
  });

  it('menampilkan 403 bagi User tanpa customer_payment.create', async () => {
    server.use(signedInAs(salesInvoiceReader));
    renderApp('/sales/customer-payments/new');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: text.newTitle })).not.toBeInTheDocument();
    });
    expect(within(document.body).queryByRole('form')).not.toBeInTheDocument();
  });

  it('tidak menganggap berubah Draf yang nominalnya hanya dimasuki lalu ditinggalkan', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices([], [salesInvoice]),
      serveDocument(customerPayment.draft()),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-payments/${documentId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await visitAmounts(user);

    expect(unloadPrevented()).toBe(false);
  });

  /** A saved Draf opened to be changed, once its open invoices are in. */
  async function openSavedDraft(
    draft: CustomerPayment,
    invoices: readonly OpenInvoice[] = [oldInvoice, salesInvoice],
  ) {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveCredit(),
      serveOpenInvoices([], invoices),
      serveDocument(draft),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-payments/${documentId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: text.fillFromOldest })).toBeEnabled();
    });
    return user;
  }

  it('menaruh baris di kisi berkepala kolom dengan sisa faktur di selnya sendiri, peringatan di bawah barisnya, dan Tunai diterima di bilah', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices([], [{ ...salesInvoice, discount: '20000' }]),
    );
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(1);
    });

    const grid = screen.getByRole('table', { name: shared.linesTitle });
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual([
      '',
      text.invoiceLabel,
      text.dueDateLabel,
      text.outstandingLabel,
      text.discountLabel,
      text.pph23Label,
      text.creditUsedLabel,
      text.cashLabel,
      text.remainingAfterLabel,
    ]);
    expect(outstandingOf(1)).toHaveTextContent('1.000.000,00');
    // An empty potongan counts as none.
    expect(discountOf(1)).toHaveAttribute('placeholder', '0,00');
    const bar = screen.getByRole('group', { name: shared.barLabel });
    expect(within(bar).getByLabelText(text.cashReceivedLabel)).toHaveTextContent('980.000,00');

    await user.clear(discountOf(1));
    expect(await within(grid).findByText(text.discountDiffers('20.000,00'))).toHaveAttribute(
      'role',
      'status',
    );
  });

  it('mengisi baris dengan papan ketik: Enter ke isian berikutnya, Alt+panah antarbaris, Ctrl+S menyimpan', async () => {
    const bodies: CustomerPaymentInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices(),
      http.post('/api/v1/customer-payments', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerPayment.draft());
      }),
      serveDocument(customerPayment.draft()),
    );
    const user = await openNew();
    await startPayment(user);
    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
    await waitFor(() => {
      expect(cashLines()).toBe(2);
    });

    await user.click(discountOf(1));
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(discountOf(2)).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(pph23Of(2)).toHaveFocus();
    await user.keyboard('{Control>}s{/Control}');

    await screen.findByText(/^Draf tersimpan pukul /);
    expect(bodies).toHaveLength(1);
  });

  it('mengisi dan menyimpan penerimaan atas 4 faktur hanya dengan papan ketik', async () => {
    const four: OpenInvoice[] = Array.from({ length: 4 }, (_, i) => ({
      ...salesInvoice,
      id: `0190f1d2-0000-7000-8000-0000000c${String(i).padStart(4, '0')}`,
      number: `INV/2026/11/${String(i + 1).padStart(4, '0')}`,
    }));
    const bodies: CustomerPaymentInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices([], four),
      http.post('/api/v1/customer-payments', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerPayment.draft());
      }),
      serveDocument(customerPayment.draft()),
    );
    const user = await openNew();
    await startPayment(user);
    await listed('INV/2026/11/0001');

    cashReceivedField().focus();
    await user.keyboard('4000000');
    checkOf('INV/2026/11/0001').focus();
    for (let row = 0; row < 4; row += 1) {
      await user.keyboard(' ');
      expect(document.activeElement).toBeChecked();
      await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    }
    await user.keyboard('{Control>}s{/Control}');

    await screen.findByText(/^Draf tersimpan pukul /);
    expect(bodies.at(0)?.allocations.map(({ cash }) => cash)).toEqual([
      '1000000',
      '1000000',
      '1000000',
      '1000000',
    ]);
  });

  it('mencentang baris dengan mengetik nominalnya, melepasnya dengan Alt+Delete, dan mengembalikannya dengan Ctrl+Z', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());
    const user = await openNew();
    await startPayment(user);
    await listed();

    await user.type(cashOf(2), '250000');

    expect(checkOf(salesInvoice.number)).toBeChecked();
    expect(cashOf(2)).toHaveFocus();
    expect(cashOf(2)).toHaveValue('250000');

    await user.keyboard('{Alt>}{Delete}{/Alt}');

    expect(checkOf(salesInvoice.number)).not.toBeChecked();
    expect(cashOf(2)).toHaveValue('');
    expect(cashOf(2)).toHaveFocus();
    expect(screen.getByText(shared.unpicked(salesInvoice.number))).toBeInTheDocument();

    await user.keyboard('{Control>}z{/Control}');

    expect(checkOf(salesInvoice.number)).toBeChecked();
    expect(cashOf(2)).toHaveValue('250000');
  });

  it('menawarkan Coba lagi saat Kredit Pelanggan gagal dimuat, tanpa menghilangkan isian (#252)', async () => {
    const credit = { failing: true };
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices(),
      http.get('/api/v1/customers/{customerId}/credit', ({ response }) =>
        credit.failing
          ? response.untyped(new HttpResponse(null, { status: 500 }))
          : response(200).json(sinarCredit),
      ),
    );
    const user = await openNew();
    await startPayment(user);
    await user.type(screen.getByLabelText(text.referenceLabel), 'TRF-009');
    expect(await screen.findByText(text.creditFailed)).toBeInTheDocument();

    credit.failing = false;
    await user.click(retryButton());

    await waitFor(() => {
      expect(figure(text.creditAvailableLabel)).toBe('400.000,00');
    });
    expect(screen.queryByText(text.creditFailed)).not.toBeInTheDocument();
    expect(screen.getByLabelText(text.referenceLabel)).toHaveValue('TRF-009');
  });

  it('tidak lagi menawarkan Urungkan sesudah baris diganti oleh Isi dari yang terlama atau Pelanggan diganti', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());
    const user = await openNew();
    await startPayment(user);
    const load = async () => {
      await user.click(screen.getByRole('button', { name: text.fillFromOldest }));
      await waitFor(() => {
        expect(cashLines()).toBe(2);
      });
    };
    const removeFirst = () => user.click(checkOf(oldInvoice.number));
    const offer = () => screen.queryByRole('button', { name: shared.undo });
    await listed();
    await load();
    await removeFirst();
    expect(offer()).toBeInTheDocument();

    // Filling checks the rows again, the unchecked one included: putting it back would repeat it.
    await load();
    expect(offer()).not.toBeInTheDocument();

    await removeFirst();
    await choose(user, text.customerLabel, shared.refLabel('BUDI', 'CV Budi'));
    expect(offer()).not.toBeInTheDocument();
  });

  it('tidak bertanya saat meninggalkan Draf tersimpan sesudah Muat faktur terbuka menghasilkan alokasi yang sama', async () => {
    const user = await openSavedDraft(customerPayment.draft());
    await user.clear(cashOf(1));
    await user.type(cashOf(1), '1');
    expect(unloadPrevented()).toBe(true);

    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));

    expect(cashOf(1)).toHaveValue('400.000,00');
    expect(cashOf(2)).toHaveValue('600.000,00');
    expect(unloadPrevented()).toBe(false);
    await user.click(screen.getByRole('link', { name: cycle.cancel }));
    expect(
      await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') }),
    ).toBeInTheDocument();
    expectNoQuestion();
  });

  it.each([
    {
      changed: 'nominal',
      invoices: [{ ...oldInvoice, outstanding: '300000' }, salesInvoice],
    },
    {
      changed: 'faktur',
      invoices: [oldInvoice, { ...salesInvoice, id: '0190f1d2-0000-7000-8000-00000000a002' }],
    },
  ])(
    'tetap bertanya bila Muat faktur terbuka mengubah $changed Draf tersimpan',
    async ({ invoices }) => {
      const user = await openSavedDraft(customerPayment.draft(), invoices);

      await user.click(screen.getByRole('button', { name: text.fillFromOldest }));

      expect(unloadPrevented()).toBe(true);
      await user.click(screen.getByRole('link', { name: cycle.cancel }));
      expect(await unsavedQuestion()).toBeInTheDocument();
    },
  );
});

describe('Form Penerimaan Pelanggan: Diskon pelunasan hanya bila faktur menjadi lunas', () => {
  // 2% of the 1.000.000 it owes: paid off with 980.000 of Tunai.
  const first: OpenInvoice = { ...salesInvoice, due_date: '2026-12-20', discount: '20000' };
  // PPh 23 of 40.000 and a discount of 40.000: paid off with 1.920.000 of Tunai.
  const second: OpenInvoice = {
    ...salesInvoice,
    id: '0190f1d2-0000-7000-8000-00000000a002',
    number: 'INV/2026/12/0002',
    due_date: '2026-12-25',
    total: '2000000',
    outstanding: '2000000',
    estimated_pph23: '40000',
    discount: '40000',
  };
  const third: OpenInvoice = {
    ...salesInvoice,
    id: '0190f1d2-0000-7000-8000-00000000a003',
    number: 'INV/2026/12/0003',
    total: '28305000',
    outstanding: '28305000',
    discount: '566100',
  };

  async function openPayment(invoices: readonly OpenInvoice[]) {
    server.use(signedInAs(admin), serveOptions, serveCredit(), serveOpenInvoices([], invoices));
    const user = await openNew();
    await startPayment(user);
    await listed(invoices[0]?.number);
    return user;
  }

  /** Types `amount` over what the isian holds, and leaves it. */
  async function retype(user: User, field: HTMLElement, amount: string) {
    await user.clear(field);
    await user.type(field, amount);
    await user.tab();
  }

  it('Isi dari yang terlama mengosongkan diskon faktur terakhir yang hanya terbayar sebagian', async () => {
    const user = await openPayment([first, second, third]);
    // 980.000 and 1.920.000 pay the first two off; 4.522.200 are left for the third.
    await user.type(cashReceivedField(), '7422200');

    await user.click(screen.getByRole('button', { name: text.fillFromOldest }));

    await waitFor(() => {
      expect(cashLines()).toBe(3);
    });
    expect(discountOf(1)).toHaveValue('20.000,00');
    expect(discountOf(2)).toHaveValue('40.000,00');
    expect(discountOf(3)).toHaveValue('');
    expect(cashOf(3)).toHaveValue('4.522.200,00');
    expect(figure(text.discountTotalLabel)).toBe('60.000,00');
    await pastTypingPause();
    expect(screen.queryByText(text.discountDiffers('0,00'))).not.toBeInTheDocument();
  });

  it.each([
    ['tepat', '2900000', '40.000,00', '1.920.000,00'],
    ['kurang satu', '2899999', '', '1.919.999,00'],
  ])(
    'Isi dari yang terlama dengan Tunai %s dari yang melunasi faktur terakhir',
    async (_, received, discount, cash) => {
      const user = await openPayment([first, second]);
      await user.type(cashReceivedField(), received);

      await user.click(screen.getByRole('button', { name: text.fillFromOldest }));

      await waitFor(() => {
        expect(cashLines()).toBe(2);
      });
      expect(discountOf(2)).toHaveValue(discount);
      expect(cashOf(2)).toHaveValue(cash);
    },
  );

  it('mengosongkan diskon begitu Tunai baris yang tidak cukup ditinggalkan, dan mengisinya lagi saat jumlahnya tepat', async () => {
    const user = await openPayment([second]);
    await user.click(checkOf(second.number));
    expect(discountOf(1)).toHaveValue('40.000,00');

    await user.clear(cashOf(1));
    await user.type(cashOf(1), '1919999');
    // Not before the isian is left.
    expect(discountOf(1)).toHaveValue('40.000,00');
    await user.tab();
    expect(discountOf(1)).toHaveValue('');

    await retype(user, cashOf(1), '1920000');
    expect(discountOf(1)).toHaveValue('40.000,00');
  });

  it('mengosongkan diskon yang diisi form sesudah tanggal melewati batas diskon dan Tunainya dikurangi', async () => {
    const user = await openPayment([second]);
    await user.click(checkOf(second.number));
    server.use(serveOpenInvoices([], [{ ...second, discount: '0' }]));
    await typeDate(user, screen.getByLabelText(text.dateLabel), '20/12/2026');
    await screen.findByText(text.discountDiffers('0,00'));
    expect(discountOf(1)).toHaveValue('40.000,00');

    await retype(user, cashOf(1), '1919999');

    expect(discountOf(1)).toHaveValue('');
  });

  it('menghitung PPh 23 dipotong dan Kredit dipakai sebagai bagian pelunasan', async () => {
    const user = await openPayment([second]);
    await user.click(checkOf(second.number));

    await retype(user, pph23Of(1), '30000');
    expect(discountOf(1)).toHaveValue('');
    await retype(user, pph23Of(1), '40000');
    expect(discountOf(1)).toHaveValue('40.000,00');

    await retype(user, creditOf(1), '100000');
    await retype(user, cashOf(1), '1820000');
    expect(discountOf(1)).toHaveValue('40.000,00');
    await retype(user, cashOf(1), '1819999');
    expect(discountOf(1)).toHaveValue('');
    await retype(user, creditOf(1), '100001');
    expect(discountOf(1)).toHaveValue('40.000,00');
  });

  it('tidak mengisikan diskon pada baris yang dimulai dengan mengetik Tunai sebagian, dan Ctrl+S menyimpannya tanpa diskon', async () => {
    const bodies: CustomerPaymentInput[] = [];
    const user = await openPayment([first]);
    server.use(
      http.post('/api/v1/customer-payments', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerPayment.draft());
      }),
      serveDocument(customerPayment.draft()),
    );
    await user.type(cashReceivedField(), '500000');

    await user.type(cashOf(1), '500000');
    // Saved from inside the isian, which leaves it first.
    await user.keyboard('{Control>}s{/Control}');

    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies.at(0)?.allocations).toEqual([
      { invoice_kind: 'SALES_INVOICE', invoice_id: first.id, cash: '500000' },
    ]);
  });

  it('tidak pernah mengubah diskon yang diketik sendiri, dan memperingatkannya pada faktur yang baru dibayar sebagian', async () => {
    const user = await openPayment([first]);
    await user.click(checkOf(first.number));
    await retype(user, cashOf(1), '500000');

    // The same figure the form would have filled, typed by the User.
    await retype(user, discountOf(1), '20000');
    await retype(user, cashOf(1), '600000');

    expect(discountOf(1)).toHaveValue('20.000,00');
    expect(await screen.findByText(text.discountDiffers('0,00'))).toHaveAttribute('role', 'status');

    // Nor filled again once the User has emptied it.
    await user.clear(discountOf(1));
    await retype(user, cashOf(1), '980000');
    expect(discountOf(1)).toHaveValue('');
  });

  it('tidak menganggap berubah Draf yang diskonnya diketik lalu dikembalikan seperti semula', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveCredit(),
      serveOpenInvoices([], [first]),
      serveDocument(customerPayment.draft()),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-payments/${documentId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    await listed(first.number);

    await user.type(discountOf(1), '1{Backspace}');
    await user.tab();

    expect(unloadPrevented()).toBe(false);
  });

  it('tidak mengubah diskon Draf tersimpan yang nominalnya hanya dimasuki lalu ditinggalkan', async () => {
    const draft = customerPayment.draft();
    const [line] = draft.allocations;
    if (line === undefined) {
      throw new Error('the draft has no allocation');
    }
    server.use(
      signedInAs(admin),
      serveOptions,
      serveCredit(),
      serveOpenInvoices([], [first]),
      serveDocument({ ...draft, allocations: [{ ...line, discount: '20000' }] }),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-payments/${documentId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    // Said once the open invoices are in: 600.000 of 1.000.000 does not pay it off.
    await screen.findByText(text.discountDiffers('0,00'));

    await visitAmounts(user);

    expect(discountOf(1)).toHaveValue('20.000,00');
    expect(unloadPrevented()).toBe(false);
  });
});

describe('Form Penerimaan Pelanggan bila faktur terbuka gagal dimuat', () => {
  const loadButton = () => screen.getByRole('button', { name: text.fillFromOldest });
  const cashReceived = cashReceivedField;

  /** A Draf whose open invoices answer 500 while `failing`, once `held` lets the answer go. */
  async function openDraft() {
    const open = { failing: false, held: Promise.resolve() };
    server.use(
      signedInAs(admin),
      serveOptions,
      serveCredit(),
      http.get('/api/v1/customer-payments/open-invoices', async ({ response }) => {
        await open.held;
        return open.failing
          ? response.untyped(new HttpResponse(null, { status: 500 }))
          : response(200).json({ items: [oldInvoice, salesInvoice] });
      }),
      serveDocument(customerPayment.draft()),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-payments/${documentId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    await waitFor(() => {
      expect(loadButton()).toBeEnabled();
    });
    return { user, open };
  }

  it('mematikan Isi dari yang terlama tanpa mengubah baris dan Tunai diterima, dan Coba lagi hanya memuat datanya', async () => {
    const { user, open } = await openDraft();
    await user.clear(cashReceived());
    open.failing = true;
    await typeDate(user, screen.getByLabelText(text.dateLabel), '11/12/2026');

    expect(await screen.findByText(text.openInvoicesFailed)).toBeInTheDocument();
    expect(loadButton()).toBeDisabled();
    expect(cashOf(1)).toHaveValue('400.000,00');
    expect(cashOf(2)).toHaveValue('600.000,00');
    expect(cashReceived()).toHaveValue('');

    const held = deferred();
    open.held = held.promise;
    open.failing = false;
    await user.click(retryButton());

    expect(retryButton()).toHaveClass('ant-btn-loading');
    expect(retryButton()).toHaveFocus();
    expect(screen.getByText(text.openInvoicesFailed)).toBeInTheDocument();
    expect(loadButton()).toBeDisabled();
    held.resolve();

    await waitFor(() => {
      expect(loadButton()).toBeEnabled();
    });
    expect(screen.queryByText(text.openInvoicesFailed)).not.toBeInTheDocument();
    // Coba lagi is gone: the focus stays in the page instead of going back to its start.
    expect(screen.getByRole('main')).toHaveFocus();
    expect(cashOf(1)).toHaveValue('400.000,00');
    expect(cashReceived()).toHaveValue('');

    await user.click(loadButton());

    expect(cashOf(1)).toHaveValue('400.000,00');
    expect(cashOf(2)).toHaveValue('1.000.000,00');
    expect(cashReceived()).toHaveValue('1.400.000,00');
  });

  it('tetap memakai faktur terbuka yang sudah ada bila memuat ulangnya gagal', async () => {
    const { user, open } = await openDraft();

    open.failing = true;
    // Back on a date already listed, the list is asked for again.
    await typeDate(user, screen.getByLabelText(text.dateLabel), '11/12/2026');
    await typeDate(user, screen.getByLabelText(text.dateLabel), '10/12/2026');

    expect(await screen.findByText(text.openInvoicesFailed)).toBeInTheDocument();
    expect(retryButton()).toBeInTheDocument();
    expect(outstandingOf(2)).toHaveTextContent('1.000.000,00');
    await user.click(loadButton());
    expect(cashOf(1)).toHaveValue('400.000,00');
    expect(cashOf(2)).toHaveValue('600.000,00');
  });
});

describe('Form Penerimaan Pelanggan: pesan atas isian yang diisi form', () => {
  const load = () => screen.getByRole('button', { name: text.fillFromOldest });

  async function start() {
    server.use(signedInAs(admin), serveOptions, serveOpenInvoices());
    const user = await openNew();
    await startPayment(user);
    return user;
  }

  it('menghilangkan "Tunai diterima wajib diisi" begitu Muat faktur terbuka mengisinya', async () => {
    const user = await start();
    await user.click(screen.getByRole('button', { name: shared.save }));
    expect(await screen.findByText(text.cashReceivedRequired)).toBeInTheDocument();

    await user.click(load());

    expect(cashReceivedField()).toHaveValue('1.400.000,00');
    await waitFor(() => {
      expect(screen.queryByText(text.cashReceivedRequired)).not.toBeInTheDocument();
    });
    expect(cashReceivedField()).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('tidak membawa pesan atas Potongan yang salah ketik begitu barisnya dilepas lalu dicentang lagi', async () => {
    const user = await start();
    await listed();
    await user.type(discountOf(1), '1,234');
    await user.tab();
    await waitFor(() => {
      expect(discountOf(1)).toHaveAttribute('aria-invalid', 'true');
    });

    await user.click(checkOf(oldInvoice.number));
    await user.click(checkOf(oldInvoice.number));

    expect(discountOf(1)).toHaveValue('');
    expect(discountOf(1)).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('tidak membawa pesan baris lama ke baris baru sesudah Pelanggan diganti', async () => {
    const user = await start();
    await user.click(load());
    await user.clear(cashOf(1));
    await user.tab();
    expect(await screen.findByText(text.cashRequired)).toBeInTheDocument();

    await choose(user, text.customerLabel, shared.refLabel('BUDI', 'CV Budi'));
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    await listed();

    expect(cashOf(1)).toHaveValue('');
    expect(screen.queryByText(text.cashRequired)).not.toBeInTheDocument();
  });

  it('menghilangkan pesan baris lama begitu Muat faktur terbuka mengganti barisnya', async () => {
    const user = await start();
    await user.click(load());
    await user.clear(cashOf(1));
    await user.tab();
    expect(await screen.findByText(text.cashRequired)).toBeInTheDocument();

    await user.click(load());

    expect(cashOf(1)).toHaveValue('400.000,00');
    await waitFor(() => {
      expect(screen.queryByText(text.cashRequired)).not.toBeInTheDocument();
    });
  });
});

describe('Simpan & ajukan Penerimaan Pelanggan tanpa baris', () => {
  it('tidak mengirim apa pun, dan menyebut yang kurang di kaki form', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenInvoices(),
      http.post('/api/v1/customer-payments', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(customerPayment.draft());
      }),
    );
    const user = await openNew();
    await startPayment(user);
    const first = await screen.findByRole('checkbox', {
      name: text.pickLabel(oldInvoice.number),
    });

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    await waitFor(() => {
      // Tunai diterima is wrong too, and comes first on screen.
      expect(cashReceivedField()).toHaveFocus();
    });
    expect(screen.getByText(shared.errorPosition(1, 2))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: shared.nextError }));
    expect(screen.getByRole('button', { name: text.lineRequired })).toBeInTheDocument();
    expect(first).toHaveFocus();
    expect(sent).toEqual([]);

    // Picked, the row answers the message.
    await user.click(first);
    await waitFor(() => {
      expect(screen.queryByText(text.lineRequired)).not.toBeInTheDocument();
    });
  });
});

// Drawn before it is answered, what is worked out from it would move the buttons (#749).
describe('Draf Penerimaan Pelanggan yang menunggu faktur terbuka', () => {
  it('tidak menggambar form sebelum faktur terbuka Pelanggannya dijawab', async () => {
    const held = deferred();
    let asked = false;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/customer-payments/open-invoices', async ({ response }) => {
        asked = true;
        await held.promise;
        return response(200).json({ items: [] });
      }),
      serveOptions,
      serveCredit(),
      serveDocument(customerPayment.draft()),
    );
    const { queryClient } = renderApp(`/sales/customer-payments/${documentId}/edit`);
    const save = () => screen.queryByRole('button', { name: messages.documentForm.save });

    // Every other answer is in: only the held one is still awaited.
    await waitFor(() => {
      expect(asked).toBe(true);
      expect(queryClient.isFetching()).toBe(1);
    });
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(queryClient.isFetching()).toBe(1);
    expect(save()).not.toBeInTheDocument();
    held.resolve();

    await waitFor(() => {
      expect(save()).toBeInTheDocument();
    });
  });

  it('tidak menggambar form sebelum Kredit Pelanggannya dijawab', async () => {
    const held = deferred();
    let asked = false;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/customers/{customerId}/credit', async ({ response }) => {
        asked = true;
        await held.promise;
        return response(200).json(sinarCredit);
      }),
      serveOptions,
      serveOpenInvoices(),
      serveDocument(customerPayment.draft()),
    );
    const { queryClient } = renderApp(`/sales/customer-payments/${documentId}/edit`);
    const save = () => screen.queryByRole('button', { name: messages.documentForm.save });

    await waitFor(() => {
      expect(asked).toBe(true);
      expect(queryClient.isFetching()).toBe(1);
    });
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(save()).not.toBeInTheDocument();
    held.resolve();

    await waitFor(() => {
      expect(save()).toBeInTheDocument();
    });
  });

  it('menunggu jawaban baru, bukan memakai faktur terbuka dari kunjungan sebelumnya', async () => {
    const held = deferred();
    server.use(
      signedInAs(admin),
      http.get('/api/v1/customer-payments/open-invoices', async ({ response }) => {
        await held.promise;
        return response(200).json({ items: [] });
      }),
      serveOptions,
      serveCredit(),
      serveDocument(customerPayment.draft()),
    );
    const { queryClient } = renderApp(`/sales/customer-payments/${documentId}/edit`);
    const draft = customerPayment.draft();
    queryClient.setQueryData(
      queryKeys.customerPayments.openInvoicesOf(draft.customer.id, draft.document_date),
      [],
    );
    queryClient.setQueryData(
      queryKeys.customers.creditOf(draft.customer.id, draft.document_date),
      sinarCredit,
    );
    const save = () => screen.queryByRole('button', { name: messages.documentForm.save });

    await waitFor(() => {
      expect(queryClient.isFetching()).toBe(1);
    });
    await act(() => new Promise((done) => setTimeout(done, 100)));
    expect(save()).not.toBeInTheDocument();
    held.resolve();

    await waitFor(() => {
      expect(save()).toBeInTheDocument();
    });
  });

  // Said a second after the form opens, as one brought about by typing is, it would move it.
  it('menampilkan peringatan yang sudah berlaku sejak form dibuka', async () => {
    server.use(
      signedInAs(admin),
      serveOpenInvoices([], []),
      serveOptions,
      serveCredit(),
      serveDocument(customerPayment.draft()),
    );
    renderApp(`/sales/customer-payments/${documentId}/edit`);
    await screen.findByRole('button', { name: messages.documentForm.save });

    expect(screen.getAllByText(messages.documentForm.notOpen)).toHaveLength(2);
  });

  it('tetap membuka form bila faktur terbukanya gagal dimuat', async () => {
    let requests = 0;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/customer-payments/open-invoices', ({ response }) => {
        requests += 1;
        return response.untyped(new HttpResponse(null, { status: 500 }));
      }),
      serveOptions,
      serveCredit(),
      serveDocument(customerPayment.draft()),
    );
    renderApp(`/sales/customer-payments/${documentId}/edit`);

    // With the buttons, not after them, which would move them; and not asked again to say so.
    await screen.findByRole('button', { name: messages.documentForm.save });
    expect(screen.getByText(messages.customerPayments.openInvoicesFailed)).toBeInTheDocument();
    expect(requests).toBe(1);
  });
});
