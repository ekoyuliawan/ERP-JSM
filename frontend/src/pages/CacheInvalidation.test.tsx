import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type {
  AccountMapping,
  Customer,
  GeneralLedger,
  InvoiceCustomer,
  OpenInvoice,
  Settlement,
  SalesInvoiceFormOptions,
  TrialBalance,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { typeDate } from '../test/date';
import { admin, signedInAs } from '../test/auth';
import { chooseAction, confirmPosting } from '../test/cycle';
import { customerPayment, manualJournal, salesInvoice } from '../test/documents';
import { budi, cash, idr, net14, net30, receivables, salaries, sinar } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';

// Cached data never goes stale on its own here, so only an invalidation can bring a change in.
const neverStale = { staleTime: Infinity };

/** A Faktur Penjualan waiting to be posted, and the same Faktur Penjualan once posted. */
const submittedInvoice = salesInvoice.submitted();
const postedInvoice = salesInvoice.posted();
const invoiceId = submittedInvoice.id;

type User = ReturnType<typeof userEvent.setup>;

async function optionsOf(user: User, label: string): Promise<string[]> {
  await user.click(screen.getByRole('combobox', { name: label }));
  const listbox = await screen.findByRole('listbox');
  // AntD keeps every open dropdown in the DOM; the options shown are those of the last one.
  const dropdown = listbox.parentElement ?? listbox;
  const titles = Array.from(dropdown.querySelectorAll('.ant-select-item-option')).map(
    (option) => option.getAttribute('title') ?? '',
  );
  await user.keyboard('{Escape}');
  return titles;
}

describe('Invalidasi lintas entitas', () => {
  it('Pelanggan baru muncul di pilihan form Faktur Penjualan tanpa memuat ulang halaman', async () => {
    const customers: InvoiceCustomer[] = [
      {
        ...sinar,
        billing_address: 'Jl. Sinar 1',
        payment_term: net30,
        withholds_pph23: false,
        vat_collector: 'NONE',
      },
    ];
    const formOptions = (): SalesInvoiceFormOptions => ({
      currency: idr,
      customers: [...customers],
      items: [],
      tax_codes: [],
      cost_centers: [],
    });
    const created: Customer = {
      ...budi,
      billing_address: 'Bandung',
      payment_term: net14,
      withholds_pph23: false,
      vat_collector: 'NONE',
      is_active: true,
      version: 1,
      created_at: '2026-12-01T03:00:00Z',
      created_by: { id: admin.id, email: admin.email, name: admin.name },
      updated_at: '2026-12-01T03:00:00Z',
      updated_by: { id: admin.id, email: admin.email, name: admin.name },
    };
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/form-options', ({ response }) =>
        response(200).json(formOptions()),
      ),
      http.get('/api/v1/customers', ({ response }) => response(200).json({ items: [], total: 0 })),
      http.get('/api/v1/customers/form-options', ({ response }) =>
        response(200).json({ payment_terms: [net14, net30] }),
      ),
      http.post('/api/v1/customers', ({ response }) => {
        customers.push({
          ...budi,
          billing_address: 'Jl. Budi 2',
          payment_term: net14,
          withholds_pph23: false,
          vat_collector: 'NONE',
        });
        return response(201).json(created);
      }),
    );
    const user = userEvent.setup();
    const { router } = renderApp('/sales/invoices/new', neverStale);
    const invoiceText = messages.salesInvoices;
    await screen.findByRole('heading', { name: invoiceText.newTitle });
    // The title shows while the form loads; it is in once it can be saved.
    await screen.findByRole('button', { name: messages.documentForm.save });
    expect(await optionsOf(user, invoiceText.customerLabel)).toEqual([
      messages.documentForm.refLabel('SINAR', 'PT Sinar Jaya'),
    ]);

    await router.navigate({ to: '/sales/customers' });
    const customerText = messages.customers;
    await user.click(await screen.findByRole('link', { name: customerText.add }));
    const form = await screen.findByRole('form', { name: customerText.addTitle });
    await user.type(within(form).getByLabelText(customerText.codeLabel), 'BUDI');
    await user.type(within(form).getByLabelText(customerText.nameLabel), 'CV Budi');
    await user.type(within(form).getByLabelText(customerText.billingAddressLabel), 'Bandung');
    await chooseOption(user, form, customerText.paymentTermLabel, net14.name);
    await user.click(within(form).getByRole('button', { name: customerText.submit }));
    await screen.findByText(customerText.saved);

    await router.navigate({ to: '/sales/invoices/new' });
    await screen.findByRole('heading', { name: invoiceText.newTitle });
    await screen.findByRole('button', { name: messages.documentForm.save });
    expect(await optionsOf(user, invoiceText.customerLabel)).toEqual([
      messages.documentForm.refLabel('SINAR', 'PT Sinar Jaya'),
      messages.documentForm.refLabel('BUDI', 'CV Budi'),
    ]);
  });

  it('Posting Jurnal Umum membuat Buku Besar yang sudah dibuka dimuat ulang', async () => {
    const submitted = manualJournal.submitted();
    const posted = manualJournal.posted();
    const journalId = submitted.id;
    const empty: GeneralLedger = {
      account: cash,
      currency: idr,
      date_from: '2026-12-01',
      date_to: '2026-12-31',
      opening_balance: { amount: '2000000', side: 'DEBIT' },
      closing_balance: { amount: '2000000', side: 'DEBIT' },
      total_debit: '0',
      total_credit: '0',
      total: 0,
      items: [],
    };
    const afterPosting: GeneralLedger = {
      ...empty,
      closing_balance: { amount: '499999.5', side: 'DEBIT' },
      total_debit: '0',
      total_credit: '0',
      total: 1,
      items: [
        {
          entry_date: '2026-12-10',
          source_type: 'MANUAL_JOURNAL',
          source_id: journalId,
          source_number: 'JV/2026/12/0001',
          entry_kind: 'ORIGINAL',
          description: 'Gaji Desember',
          side: 'CREDIT',
          amount: '1500000.5',
          balance: { amount: '499999.5', side: 'DEBIT' },
        },
      ],
    };
    let journal = submitted;
    let ledger = empty;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/reports/general-ledger/options', ({ response }) =>
        response(200).json({ accounts: [cash, salaries], cost_centers: [] }),
      ),
      http.get('/api/v1/reports/general-ledger', ({ response }) => response(200).json(ledger)),
      http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
        response(200).json(journal),
      ),
      http.post('/api/v1/manual-journals/{manualJournalId}/post', ({ response }) => {
        journal = posted;
        ledger = afterPosting;
        return response(200).json(journal);
      }),
    );
    const user = userEvent.setup();
    const ledgerPath = `/finance/general-ledger?account_id=${cash.id}&date_from=2026-12-01&date_to=2026-12-31`;
    const { router } = renderApp(ledgerPath, neverStale);
    const reportText = messages.reports;
    await waitFor(() => {
      expect(screen.getByLabelText(reportText.closingBalance)).toHaveTextContent('2.000.000,00 D');
    });

    await router.navigate({ href: `/finance/manual-journals/${journalId}` });
    const journalTextCycle = messages.sourceDocument('Jurnal Umum');
    await confirmPosting(user);
    await screen.findByRole('heading', { name: journalTextCycle.detailTitle('JV/2026/12/0001') });

    await router.navigate({ href: ledgerPath });
    expect(await screen.findByRole('link', { name: 'JV/2026/12/0001' })).toBeInTheDocument();
    expect(screen.getByLabelText(reportText.closingBalance)).toHaveTextContent('499.999,50 D');
  });

  it('Void Faktur Penjualan membuat Neraca Saldo dan daftar Tahun Fiskal dimuat ulang', async () => {
    const voided = salesInvoice.voided();
    const zero = {
      opening_debit: '0',
      opening_credit: '0',
      debit: '0',
      credit: '0',
      closing_debit: '0',
      closing_credit: '0',
    };
    const trialBalance: TrialBalance = {
      currency: idr,
      date_from: '2026-04-01',
      date_to: '2026-04-30',
      rows: [],
      totals: zero,
    };
    let invoice = postedInvoice;
    const requests = { trialBalance: 0, fiscalYears: 0 };
    server.use(
      signedInAs(admin),
      http.get('/api/v1/reports/trial-balance', ({ response }) => {
        requests.trialBalance += 1;
        return response(200).json(trialBalance);
      }),
      http.get('/api/v1/fiscal-years', ({ request, response }) => {
        // The bar asks for the open period on its own, without a page.
        if (new URL(request.url).searchParams.has('page')) {
          requests.fiscalYears += 1;
        }
        return response(200).json({ items: [], total: 0 });
      }),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(invoice),
      ),
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/void', ({ response }) => {
        invoice = voided;
        return response(200).json(invoice);
      }),
    );
    const user = userEvent.setup();
    const trialBalancePath = '/finance/trial-balance?date_from=2026-04-01&date_to=2026-04-30';
    const { router } = renderApp(trialBalancePath, neverStale);
    await waitFor(() => {
      expect(requests.trialBalance).toBe(1);
    });
    await router.navigate({ to: '/finance/fiscal-years' });
    await screen.findByRole('heading', { name: messages.fiscalPeriods.title });
    await waitFor(() => {
      expect(requests.fiscalYears).toBe(1);
    });

    await router.navigate({ href: `/sales/invoices/${invoiceId}` });
    const invoiceTextCycle = messages.sourceDocument('Faktur Penjualan');
    await screen.findByRole('heading', {
      name: invoiceTextCycle.detailTitle('INV/2026/03/0001'),
    });
    await chooseAction(user, invoiceTextCycle.void);
    const dialog = await screen.findByRole('dialog', {
      name: invoiceTextCycle.voidTitle('INV/2026/03/0001'),
    });
    const date = within(dialog).getByLabelText(messages.voidForm.dateLabel);
    await typeDate(user, date, '2/4/2026');
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah harga');
    await user.click(within(dialog).getByRole('button', { name: invoiceTextCycle.confirmVoid }));
    await screen.findByText(messages.documentStatus.VOIDED, { selector: '[data-status]' });

    await router.navigate({ href: trialBalancePath });
    await waitFor(() => {
      expect(requests.trialBalance).toBe(2);
    });
    await router.navigate({ to: '/finance/fiscal-years' });
    await waitFor(() => {
      expect(requests.fiscalYears).toBe(2);
    });
  });

  it('Posting Faktur Penjualan mengunci Piutang Usaha di Pemetaan Akun yang sudah dibuka', async () => {
    const arTrade: AccountMapping = {
      code: 'AR_TRADE',
      account: receivables,
      candidates: [receivables],
      version: 2,
      locked: false,
    };
    let mapping = arTrade;
    let invoice = submittedInvoice;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/account-mappings', ({ response }) =>
        response(200).json({ items: [mapping] }),
      ),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(invoice),
      ),
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/post', ({ response }) => {
        invoice = postedInvoice;
        // The first line on the AR_TRADE Account freezes its mapping (ADR 0013).
        mapping = { ...arTrade, locked: true };
        return response(200).json(invoice);
      }),
    );
    const user = userEvent.setup();
    const { router } = renderApp('/finance/account-mappings', neverStale);
    const mappingText = messages.accountMappings;
    const form = () => screen.getByRole('form', { name: mappingText.codes.AR_TRADE.label });
    // The title shows at once; the mappings once they have loaded.
    await screen.findByRole('form', { name: mappingText.codes.AR_TRADE.label });
    expect(within(form()).getByRole('combobox')).toBeInTheDocument();

    await router.navigate({ href: `/sales/invoices/${invoiceId}` });
    const invoiceTextCycle = messages.sourceDocument('Faktur Penjualan');
    await confirmPosting(user);
    await screen.findByRole('heading', { name: invoiceTextCycle.detailTitle('INV/2026/03/0001') });

    await router.navigate({ to: '/finance/account-mappings' });
    await screen.findByRole('heading', { name: mappingText.title });
    // The locked mapping is shown by another form than the editor, so it is looked up afresh.
    await waitFor(() => {
      expect(within(form()).getByText(mappingText.locked)).toBeInTheDocument();
    });
    expect(within(form()).queryByRole('combobox')).not.toBeInTheDocument();
  });
  it('Posting Penerimaan Pelanggan memuat ulang sisa faktur yang dilunasinya dan faktur terbuka Pelanggan', async () => {
    const unpaid: Settlement = {
      outstanding: '377502.79',
      status: 'UNPAID',
      payments: [],
      credit_notes: [],
      pending_payments: [],
    };
    const partlyPaid: Settlement = {
      outstanding: '277502.79',
      status: 'PARTIAL',
      payments: [
        {
          customer_payment_id: customerPayment.draft().id,
          number: 'PP/BCA/2026/12/0001',
          document_date: '2026-12-10',
          settled: '100000',
        },
      ],
      credit_notes: [],
      pending_payments: [],
    };
    const open = (outstanding: string): OpenInvoice => ({
      kind: 'SALES_INVOICE',
      id: invoiceId,
      number: 'INV/2026/03/0001',
      invoice_date: '2026-03-10',
      due_date: '2026-04-09',
      estimated_pph23: '0',
      discount: '0',
      pending_payments: [],
      total: '377502.79',
      outstanding,
    });
    let invoice = salesInvoice.posted({ settlement: unpaid });
    let openInvoices = [open('377502.79')];
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(invoice),
      ),
      http.get('/api/v1/customer-payments/open-invoices', ({ response }) =>
        response(200).json({ items: openInvoices }),
      ),
      http.get('/api/v1/customer-payments/form-options', ({ response }) =>
        response(200).json({ currency: idr, customers: [sinar], cash_accounts: [] }),
      ),
      http.get('/api/v1/customer-payments/{customerPaymentId}', ({ response }) =>
        response(200).json(customerPayment.submitted()),
      ),
      http.post('/api/v1/customer-payments/{customerPaymentId}/post', ({ response }) => {
        invoice = salesInvoice.posted({ settlement: partlyPaid });
        openInvoices = [open('277502.79')];
        return response(200).json(customerPayment.posted());
      }),
    );
    const user = userEvent.setup();
    const { router } = renderApp(`/sales/invoices/${invoiceId}`, neverStale);
    const settlementText = messages.settlement;
    await screen.findByText(settlementText.status.UNPAID);
    const paymentCycle = messages.sourceDocument('Penerimaan Pelanggan');

    await router.navigate({ href: `/sales/customer-payments/${customerPayment.draft().id}` });
    await confirmPosting(user);
    await screen.findByRole('heading', { name: paymentCycle.detailTitle('PP/BCA/2026/12/0001') });

    await router.navigate({ href: `/sales/invoices/${invoiceId}` });
    expect(await screen.findByText(settlementText.status.PARTIAL)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'PP/BCA/2026/12/0001' })).toBeInTheDocument();
  });
});
