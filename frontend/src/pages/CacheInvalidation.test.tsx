import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type {
  AccountMapping,
  Customer,
  GeneralLedger,
  InvoiceCustomer,
  ManualJournal,
  Me,
  SalesInvoice,
  SalesInvoiceFormOptions,
  TrialBalance,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, salesInvoiceReader, signedInAs } from '../test/auth';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

// Cached data never goes stale on its own here, so only an invalidation can bring a change in.
const neverStale = { staleTime: Infinity };

const idr = { code: 'IDR', minor_unit: 2 };

const sinar = {
  id: '0190f1d2-0000-7000-8000-0000000c0001',
  code: 'SINAR',
  name: 'PT Sinar Jaya',
};
const jasa = { id: '0190f1d2-0000-7000-8000-0000000b0001', code: 'JASA', name: 'Jasa' };
const revenue = {
  id: '0190f1d2-0000-7000-8000-0000000a4101',
  code: '4101',
  name: 'Pendapatan Jasa',
};
const invoiceId = '0190f1d2-0000-7000-8000-00000000f001';
/** A Faktur Penjualan waiting to be posted. */
const submittedInvoice: SalesInvoice = {
  id: invoiceId,
  draft_code: 'DRAFT-0001',
  status: 'SUBMITTED',
  customer: sinar,
  invoice_date: '2026-03-10',
  due_date: '2026-04-09',
  currency: idr,
  exchange_rate: '1',
  lines: [
    {
      line_no: 1,
      item: jasa,
      description: 'Jasa Maret',
      quantity: '1',
      unit: 'Orang',
      unit_price: '1000000',
      amount: '1000000',
      dpp_amount: '0',
      ppn_amount: '0',
      revenue_account: revenue,
    },
  ],
  subtotal: '1000000',
  total_dpp: '0',
  total_ppn: '0',
  total: '1000000',
  version: 4,
  trail: {
    created_at: '2026-03-10T02:00:00Z',
    created_by: { id: admin.id, email: admin.email },
    updated_at: '2026-03-10T03:00:00Z',
    updated_by: { id: admin.id, email: admin.email },
    submitted_at: '2026-03-11T02:00:00Z',
    submitted_by: { id: admin.id, email: admin.email },
  },
};

const postedInvoice: SalesInvoice = {
  ...submittedInvoice,
  number: 'INV/2026/03/0001',
  status: 'POSTED',
  version: 5,
  trail: {
    ...submittedInvoice.trail,
    posted_at: '2026-03-12T02:00:00Z',
    posted_by: { id: admin.id, email: admin.email },
  },
};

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
    const sinar: InvoiceCustomer = {
      id: '0190f1d2-0000-7000-8000-0000000c0001',
      code: 'SINAR',
      name: 'PT Sinar Jaya',
      payment_term_days: 30,
    };
    const customers: InvoiceCustomer[] = [sinar];
    const formOptions = (): SalesInvoiceFormOptions => ({
      currency: idr,
      customers: [...customers],
      items: [],
      tax_codes: [],
      cost_centers: [],
    });
    const budi: Customer = {
      id: '0190f1d2-0000-7000-8000-0000000c0002',
      code: 'BUDI',
      name: 'CV Budi',
      billing_address: 'Bandung',
      payment_term_days: 14,
      is_active: true,
      version: 1,
      updated_at: '2026-12-01T03:00:00Z',
      updated_by: { id: admin.id, email: admin.email },
    };
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/form-options', ({ response }) =>
        response(200).json(formOptions()),
      ),
      http.get('/api/v1/customers', ({ response }) => response(200).json({ items: [], total: 0 })),
      http.post('/api/v1/customers', ({ response }) => {
        customers.push({ id: budi.id, code: budi.code, name: budi.name, payment_term_days: 14 });
        return response(201).json(budi);
      }),
    );
    const user = userEvent.setup();
    const { router } = renderApp('/sales/invoices/new', neverStale);
    const invoiceText = messages.salesInvoices;
    await screen.findByRole('heading', { name: invoiceText.newTitle });
    expect(await optionsOf(user, invoiceText.customerLabel)).toEqual([
      invoiceText.refLabel('SINAR', 'PT Sinar Jaya'),
    ]);

    await router.navigate({ to: '/sales/customers' });
    const customerText = messages.customers;
    await user.click(await screen.findByRole('button', { name: customerText.add }));
    const dialog = await screen.findByRole('dialog', { name: customerText.addTitle });
    await user.type(within(dialog).getByLabelText(customerText.codeLabel), 'BUDI');
    await user.type(within(dialog).getByLabelText(customerText.nameLabel), 'CV Budi');
    await user.type(within(dialog).getByLabelText(customerText.billingAddressLabel), 'Bandung');
    await user.click(within(dialog).getByRole('button', { name: customerText.submit }));
    await screen.findByText(customerText.saved);

    await router.navigate({ to: '/sales/invoices/new' });
    await screen.findByRole('heading', { name: invoiceText.newTitle });
    expect(await optionsOf(user, invoiceText.customerLabel)).toEqual([
      invoiceText.refLabel('SINAR', 'PT Sinar Jaya'),
      invoiceText.refLabel('BUDI', 'CV Budi'),
    ]);
  });

  it('Posting Jurnal Umum membuat Buku Besar yang sudah dibuka dimuat ulang', async () => {
    const cash = { id: '0190f1d2-0000-7000-8000-0000000a1101', code: '1101', name: 'Kas' };
    const salaries = {
      id: '0190f1d2-0000-7000-8000-0000000a6101',
      code: '6101',
      name: 'Beban Gaji',
    };
    const journalId = '0190f1d2-0000-7000-8000-00000000a001';
    const submitted: ManualJournal = {
      id: journalId,
      draft_code: 'DRAFT-0007',
      journal_date: '2026-12-10',
      description: 'Gaji Desember',
      status: 'SUBMITTED',
      currency: idr,
      exchange_rate: '1',
      total_debit: '1500000',
      total_credit: '1500000',
      lines: [
        { account: salaries, side: 'DEBIT', amount: '1500000' },
        { account: cash, side: 'CREDIT', amount: '1500000' },
      ],
      version: 4,
      trail: {
        created_at: '2026-12-10T02:00:00Z',
        created_by: { id: admin.id, email: admin.email },
        updated_at: '2026-12-10T03:00:00Z',
        updated_by: { id: admin.id, email: admin.email },
        submitted_at: '2026-12-11T01:00:00Z',
        submitted_by: { id: admin.id, email: admin.email },
      },
    };
    const posted: ManualJournal = {
      ...submitted,
      status: 'POSTED',
      number: 'JV/2026/12/0001',
      version: 5,
      trail: {
        ...submitted.trail,
        posted_at: '2026-12-11T02:00:00Z',
        posted_by: { id: admin.id, email: admin.email },
      },
    };
    const empty: GeneralLedger = {
      account: cash,
      currency: idr,
      date_from: '2026-12-01',
      date_to: '2026-12-31',
      opening_balance: { amount: '2000000', side: 'DEBIT' },
      closing_balance: { amount: '2000000', side: 'DEBIT' },
      total: 0,
      items: [],
    };
    const afterPosting: GeneralLedger = {
      ...empty,
      closing_balance: { amount: '500000', side: 'DEBIT' },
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
          amount: '1500000',
          balance: { amount: '500000', side: 'DEBIT' },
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
    const journalText = messages.manualJournals;
    await user.click(await screen.findByRole('button', { name: journalText.post }));
    await screen.findByRole('heading', { name: journalText.detailTitle('JV/2026/12/0001') });

    await router.navigate({ href: ledgerPath });
    expect(await screen.findByRole('link', { name: 'JV/2026/12/0001' })).toBeInTheDocument();
    expect(screen.getByLabelText(reportText.closingBalance)).toHaveTextContent('500.000,00 D');
  });

  it('Void Faktur Penjualan membuat Neraca Saldo dan daftar Tahun Fiskal dimuat ulang', async () => {
    const voider: Me = {
      ...salesInvoiceReader,
      id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e35',
      email: 'akuntan@jsm.co.id',
      permissions: [
        'sales_invoice.read',
        'sales_invoice.void',
        'journal_entry.read',
        'fiscal_period.read',
      ],
    };
    const voided: SalesInvoice = {
      ...postedInvoice,
      status: 'VOIDED',
      version: 6,
      trail: {
        ...postedInvoice.trail,
        voided_at: '2026-04-02T02:00:00Z',
        voided_by: { id: voider.id, email: voider.email },
        void_date: '2026-04-02',
        void_reason: 'Salah harga',
      },
    };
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
      signedInAs(voider),
      http.get('/api/v1/reports/trial-balance', ({ response }) => {
        requests.trialBalance += 1;
        return response(200).json(trialBalance);
      }),
      http.get('/api/v1/fiscal-years', ({ response }) => {
        requests.fiscalYears += 1;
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
    const invoiceText = messages.salesInvoices;
    await user.click(await screen.findByRole('button', { name: invoiceText.void }));
    const dialog = await screen.findByRole('dialog', {
      name: invoiceText.voidTitle('INV/2026/03/0001'),
    });
    const date = within(dialog).getByLabelText(messages.voidForm.dateLabel);
    await user.clear(date);
    await user.type(date, '2026-04-02');
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah harga');
    await user.click(within(dialog).getByRole('button', { name: invoiceText.confirmVoid }));
    await screen.findByText(invoiceText.status.VOIDED, { selector: '.ant-tag' });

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
    const receivables = {
      id: '0190f1d2-0000-7000-8000-0000000a1201',
      code: '1201',
      name: 'Piutang Usaha',
    };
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
    await screen.findByRole('heading', { name: mappingText.title });
    expect(within(form()).getByRole('combobox')).toBeInTheDocument();

    await router.navigate({ href: `/sales/invoices/${invoiceId}` });
    const invoiceText = messages.salesInvoices;
    await user.click(await screen.findByRole('button', { name: invoiceText.post }));
    await screen.findByRole('heading', { name: invoiceText.detailTitle('INV/2026/03/0001') });

    await router.navigate({ to: '/finance/account-mappings' });
    await screen.findByRole('heading', { name: mappingText.title });
    // The locked mapping is shown by another form than the editor, so it is looked up afresh.
    await waitFor(() => {
      expect(within(form()).getByText(mappingText.locked)).toBeInTheDocument();
    });
    expect(within(form()).queryByRole('combobox')).not.toBeInTheDocument();
  });
});
