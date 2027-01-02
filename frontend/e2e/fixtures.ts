// Fixed data of the browser checks that the whole of e2e/ builds on: the page checks, the page opener
// of `npm run shoot`, and the NVDA tasks (e2e/nvda). The rest of the data is in e2e/fixtures/.
import type { components } from '../src/lib/api/schema.d.ts';

export type Schemas = components['schemas'];

export const today = new Date('2026-04-15T03:00:00Z');
export const idr: Schemas['Currency'] = { code: 'IDR', minor_unit: 2 };
export const customer: Schemas['CustomerRef'] = {
  id: '0190f1d2-0000-7000-8000-0000000c0001',
  code: 'SINAR',
  name: 'PT Sinar Jaya',
};
export const user = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e1f',
  email: 'admin@jsm.co.id',
  name: 'admin@jsm.co.id',
};
export const account = (code: string, name: string) => ({
  id: `0190f1d2-0000-7000-8000-0000000a${code}`,
  code,
  name,
});
export const me: Schemas['Me'] = {
  ...user,
  fiscal_year_start_month: 1,
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
  // The earliest open period of `fiscalYears` (fixtures/ownPages.ts).
  open_since: '2026-03-01',
  roles: [{ id: '0190f1d2-0000-7000-8000-0000000d0001', name: 'Akuntan', is_system: false }],
  company: {
    legal_name: 'PT Jaya Sentosa Makmur',
    npwp: '0123456789012345',
    address: 'Jl. Industri No. 7, Bekasi',
  },
  permissions: [
    'company_settings.read',
    'account.read',
    'cash_account.read',
    'financial_report.read',
    'fiscal_period.read',
    'customer.read',
    'customer.create',
    'customer.update',
    'vendor.read',
    'vendor.create',
    'vendor.update',
    'ap_bill.read',
    'ap_bill.post',
    'ap_bill.void',
    'vendor_deposit.read',
    'vendor_deposit.post',
    'vendor_deposit.void',
    'vendor_payment.read',
    'vendor_payment.post',
    'vendor_payment.void',
    'sales_invoice.read',
    'sales_invoice.create',
    'sales_invoice.post',
    'sales_invoice.void',
    'customer_deposit.read',
    'customer_deposit.post',
    'customer_deposit.void',
    'opening_receivable.read',
    'opening_receivable.post',
    'opening_receivable.void',
    'opening_payable.read',
    'opening_payable.post',
    'opening_payable.void',
    'customer_payment.read',
    'customer_payment.post',
    'customer_payment.void',
    'credit_note.read',
    'credit_note.post',
    'credit_note.void',
    'customer_refund.read',
    'customer_refund.post',
    'customer_refund.void',
    'cash_receipt.read',
    'cash_receipt.post',
    'cash_receipt.void',
    'cash_disbursement.read',
    'cash_disbursement.post',
    'cash_disbursement.void',
    'cash_transfer.read',
    'cash_transfer.post',
    'cash_transfer.void',
    'manual_journal.read',
    'manual_journal.post',
    'manual_journal.void',
    'withholding_certificate.read',
    'withholding_certificate.update',
    'faktur_pajak.update',
    'vendor_withholding_certificate.update',
  ],
};

/** A name of 100 characters with no space to turn at, and a figure of 13 digits. */
export const unbroken = 'Sinarjayaabadimakmursentosa'.repeat(4).slice(0, 100);
export const huge = '9999999999999';

export const healthy = { status: 'ok', database: 'ok' };

export const longName =
  'PT Sinar Jaya Abadi Makmur Sentosa Cabang Kawasan Industri Jababeka Tahap Dua Bekasi Timur';

export const summaries: Schemas['SalesInvoiceSummary'][] = (
  ['DRAFT', 'SUBMITTED', 'POSTED', 'VOIDED'] as const
).map((status, index) => ({
  id: `0190f1d2-0000-7000-8000-00000000f00${String(index + 1)}`,
  draft_code: `DRAFT-000${String(index + 1)}`,
  ...(status === 'POSTED' || status === 'VOIDED'
    ? { number: `INV/2026/03/000${String(index + 1)}` }
    : {}),
  status,
  returned: false,
  provisional: false,
  // One name as long as they come, which must turn to a second line.
  customer: index === 0 ? { ...customer, name: longName } : customer,
  invoice_date: '2026-03-10',
  due_date: '2026-04-09',
  currency: idr,
  total: '13320000',
  awaiting_tax_invoice: status === 'POSTED',
  ...(status === 'POSTED'
    ? { outstanding: '3320000', settlement_status: 'PARTIAL' as const, days_overdue: 33 }
    : {}),
}));

/** A line with everything filled in, as each line of a submitted Faktur Penjualan is. */
export type CompleteLine = Schemas['SalesInvoiceLine'] &
  Required<
    Pick<
      Schemas['SalesInvoiceLine'],
      | 'item'
      | 'quantity'
      | 'unit_price'
      | 'amount'
      | 'dpp_amount'
      | 'ppn_amount'
      | 'revenue_account'
    >
  >;

export const line: CompleteLine = {
  line_no: 1,
  item: { id: '0190f1d2-0000-7000-8000-0000000b0001', code: 'JASA', name: 'Jasa Outsourcing' },
  description: 'Jasa Outsourcing Maret',
  quantity: '1',
  unit: 'Orang',
  unit_price: '12000000',
  amount: '12000000',
  tax_code: {
    id: '0190f1d2-0000-7000-8000-0000000d0012',
    code: 'PPN12',
    name: 'PPN 12%',
    is_active: true,
  },
  dpp_amount: '11000000',
  ppn_amount: '1320000',
  revenue_account: account('4101', 'Pendapatan Jasa'),
  cancelled: '0',
  incomplete: false,
};

export const settlement: Schemas['Settlement'] = {
  outstanding: '3320000',
  status: 'PARTIAL',
  payments: [
    {
      customer_payment_id: '0190f1d2-0000-7000-8000-0000000f0001',
      number: 'PAY/2026/03/0001',
      document_date: '2026-03-20',
      settled: '10000000',
    },
  ],
  credit_notes: [],
  pending_payments: [],
};

export const posted: Schemas['SalesInvoice'] = {
  id: '0190f1d2-0000-7000-8000-00000000f003',
  draft_code: 'DRAFT-0003',
  number: 'INV/2026/03/0003',
  status: 'POSTED',
  provisional: false,
  customer,
  subject: 'Jasa pengamanan dan kebersihan gedung Cakung',
  service_period_from: '2026-03-01',
  service_period_to: '2026-03-01',
  invoice_date: '2026-03-10',
  due_date: '2026-04-09',
  currency: idr,
  exchange_rate: '1',
  lines: [line],
  subtotal: '12000000',
  total_dpp: '11000000',
  total_ppn: '1320000',
  total: '13320000',
  deposits: [],
  total_deposit: '0',
  total_deposit_ppn: '0',
  vat_collector: 'NONE',
  ppn_collected_by_customer: false,
  ppn_collected: '0',
  net_total: '13320000',
  settlement,
  version: 3,
  trail: {
    created_at: '2026-03-10T02:00:00Z',
    created_by: user,
    updated_at: '2026-03-12T02:00:00Z',
    updated_by: user,
    submitted_at: '2026-03-11T02:00:00Z',
    submitted_by: user,
    posted_at: '2026-03-12T02:00:00Z',
    posted_by: user,
    journal_entry: {
      id: '0190f1d2-0000-7000-8000-00000000e001',
      entry_date: '2026-03-10',
      entry_kind: 'ORIGINAL',
      source_type: 'SALES_INVOICE',
      source_number: 'INV/2026/03/0003',
      description: 'Faktur Penjualan INV/2026/03/0003 - PT Sinar Jaya',
      lines: (
        [
          ['DEBIT', '1201', 'Piutang Usaha', '13320000'],
          ['CREDIT', '4101', 'Pendapatan Jasa', '12000000'],
          ['CREDIT', '2101', 'PPN Keluaran', '1320000'],
        ] as const
      ).map(([side, code, name, amount]) => ({
        account: account(code, name),
        side,
        currency_code: 'IDR',
        exchange_rate: '1',
        amount_tx: amount,
        amount_base: amount,
      })),
    },
  },
};

/** The Entri Jurnal Posting would write for `submitted`, as the server says it before. */
export const journalPreview: Schemas['JournalPreview'] = {
  entry_date: '2026-03-10',
  lines: posted.trail.journal_entry?.lines ?? [],
};

/** The same Faktur before its Posting, for the confirmation that asks. */
export const submitted: Schemas['SalesInvoice'] = {
  ...posted,
  id: '0190f1d2-0000-7000-8000-00000000f002',
  draft_code: 'DRAFT-0002',
  status: 'SUBMITTED',
};

export const costCenterRef = {
  id: '0190f1d2-0000-7000-8000-0000000e0001',
  code: 'OPS-JKT',
  name: 'Operasional Jakarta',
};

// What a Draf of Faktur Penjualan is edited with: names as long as a real one gets on a line.
export const soldAs = [
  ['SATPAM', 'Jasa Satuan Pengamanan', 'Jasa pengamanan gudang Cakung, Desember 2026', 'Orang'],
  ['BERSIH', 'Jasa Kebersihan Gedung', 'Jasa kebersihan kantor dan gudang, Desember 2026', 'Orang'],
  ['SUPIR', 'Jasa Pengemudi Operasional', 'Pengemudi antar kota, Desember 2026', 'Orang'],
  ['SERAGAM', 'Seragam Lapangan Lengkap', 'Seragam lapangan petugas baru', 'Set'],
] as const;
export const priced = [
  ['12', '5850000', '70200000'],
  ['8', '4650000', '37200000'],
  ['7', '6200000', '43400000'],
  ['25', '385000', '9625000'],
] as const;

export const draftLines: CompleteLine[] = soldAs.map(([code, name, description, unit], index) => {
  const [quantity, unit_price, amount] = priced[index] ?? priced[0];
  return {
    ...line,
    line_no: index + 1,
    item: { id: `0190f1d2-0000-7000-8000-0000000b000${String(index + 1)}`, code, name },
    description,
    unit,
    quantity,
    unit_price,
    amount,
    cost_center: costCenterRef,
  };
});

export const draft: Schemas['SalesInvoice'] = {
  ...posted,
  id: '0190f1d2-0000-7000-8000-00000000f011',
  draft_code: 'DRAFT-0011',
  number: undefined,
  status: 'DRAFT',
  customer_reference: 'PO-SJ/2026/1204',
  lines: draftLines,
  settlement: undefined,
};

export const formOptions: Schemas['SalesInvoiceFormOptions'] = {
  currency: idr,
  customers: [
    {
      ...customer,
      billing_address: 'Jl. Raya Cakung Cilincing Kav. 14, Jakarta Utara 14140',
      payment_term: { id: '0190f1d2-0000-7000-8000-0000000f1001', name: 'Net 30', net_days: 30 },
      withholds_pph23: false,
      vat_collector: 'NONE',
    },
  ],
  items: draftLines.map(({ item, unit }) => ({ ...item, unit })),
  tax_codes: [
    {
      id: '0190f1d2-0000-7000-8000-0000000d0012',
      code: 'PPN12',
      name: 'PPN 12%',
      dpp_numerator: 11,
      dpp_denominator: 12,
      ppn_rate: '0.12',
      pph23_rate: '0.02',
    },
  ],
  cost_centers: [costCenterRef],
};
