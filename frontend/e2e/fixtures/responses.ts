// What the API answers when a check says nothing else.
import {
  type Schemas,
  account,
  customer,
  draft,
  formOptions,
  idr,
  journalPreview,
  me,
  posted,
  submitted,
  summaries,
  user,
} from '../fixtures.ts';
import {
  lastPrices,
  long,
  longDraft,
  review,
  unposted,
  worst,
  worstDraft,
  worstUnposted,
} from './invoices.ts';
import { certificates, customers, unreceived } from './records.ts';
import {
  apBills,
  customerDeposits,
  vendorDeposits,
  vendorWithholdings,
  vendorPayment,
  vendorPayments,
  cashDisbursements,
  cashReceipts,
  cashTransfers,
  creditNotes,
  customerPayments,
  customerRefunds,
  disbursement,
  journal,
  manualJournals,
  note,
  oldPayable,
  opening,
  openingPayables,
  openingReceivables,
  payment,
  receipt,
  refund,
  transfer,
  waiting,
} from './documents.ts';
import { fiscalYears } from './ownPages.ts';
import { found } from './search.ts';
import { handover, handoverFormOptions, handovers } from './handovers.ts';

export const oneRow = (items: unknown[]) => ({ items, total: items.length });

/** A list the server queues, with the counts of its queues and the sums of its posted. */
export const summed = (items: unknown[]) => ({
  ...oneRow(items),
  summary: {
    queues: { all: 67, open: 25, overdue: 5, submitted: 4, no_tax_invoice: 10 },
    posted: { count: 59, total: '6993943500', outstanding: '4193901500' },
  },
});
/** With the queue Belum dibalik, which only Jurnal Umum counts. */
const withUnreversed = (page: ReturnType<typeof summed>, unreversed: number) => ({
  ...page,
  summary: { ...page.summary, queues: { ...page.summary.queues, unreversed } },
});
export const noFilters = { customers: [], cash_accounts: [] };

// Beranda: what the company holds, what it is owed by age, and a Penerimaan that waits.
export const holding = (
  code: string,
  name: string,
  balance: string,
  is_active = true,
): Schemas['CashAccount'] => ({
  id: `0190f1d2-0000-7000-8000-0000000cb${code.padStart(3, '0')}`,
  code,
  name,
  kind: 'BANK',
  account: account('1102', 'Bank BCA'),
  allow_overdraft: false,
  is_active,
  balance,
  version: 1,
  updated_at: '2026-04-01T02:00:00Z',
  updated_by: user,
});
export const cashAccounts = (items: Schemas['CashAccount'][]): Schemas['CashAccountPage'] => ({
  items,
  total: items.length,
  currency: idr,
});
export const owed = (
  [current, days_1_30, days_31_60, days_61_90, over_90, total]: readonly [
    string,
    string,
    string,
    string,
    string,
    string,
  ],
  credit: string,
  balance: string,
): Schemas['ReceivablesAging'] => ({
  as_of: '2026-04-15',
  currency: idr,
  customers: [],
  totals: {
    buckets: { current, days_1_30, days_31_60, days_61_90, over_90, total },
    credit,
    balance,
  },
});
export const homeCash = cashAccounts([
  holding('1', 'BCA Operasional', '1284990000.5'),
  holding('2', 'Mandiri Penampungan Gaji', '412365000'),
  holding('3', 'Kas Kecil Cabang Surabaya', '7500000'),
  holding('4', 'BNI Lama', '250000', false),
]);
/** One document past due in Umur Piutang that is no Faktur Penjualan. */
const lateDocument = (
  index: number,
  kind: Schemas['InvoiceKind'],
  days: number,
  outstanding: string,
): Schemas['AgingInvoice'] => ({
  kind,
  id: `0190f1d2-0000-7000-8000-00000000f2${String(index).padStart(2, '0')}`,
  number: `DOK/2026/02/00${String(index).padStart(2, '0')}`,
  invoice_date: '2026-01-02',
  due_date: '2026-03-13',
  days_overdue: days,
  outstanding,
  bucket: 'DAYS_31_60',
});
export const homeAging: Schemas['ReceivablesAging'] = {
  ...owed(
    ['398490000', '178071750', '58830000', '0', '27750000', '663141750'],
    '8880000',
    '654261750',
  ),
  // Beranda names these under its list of Faktur Penjualan (#846).
  customers: [
    {
      customer,
      invoices: [
        lateDocument(1, 'CUSTOMER_DEPOSIT', 33, '27750000'),
        lateDocument(2, 'OPENING_RECEIVABLE', 45, '5000000'),
      ],
      buckets: {
        current: '0',
        days_1_30: '0',
        days_31_60: '32750000',
        days_61_90: '0',
        over_90: '0',
        total: '32750000',
      },
      credit: '0',
      balance: '32750000',
    },
  ],
};

/** Today of the checks is 15 April 2026. */
const overdue = (
  index: number,
  name: string,
  days: number,
  outstanding: string,
): Schemas['SalesInvoiceSummary'] => ({
  id: `0190f1d2-0000-7000-8000-00000000f1${String(index).padStart(2, '0')}`,
  draft_code: `DRAFT-01${String(index).padStart(2, '0')}`,
  number: `INV/2026/02/00${String(index).padStart(2, '0')}`,
  status: 'POSTED',
  returned: false,
  provisional: false,
  customer: { ...customer, name },
  invoice_date: '2026-02-10',
  due_date: '2026-03-13',
  currency: idr,
  total: outstanding,
  outstanding,
  settlement_status: 'UNPAID',
  days_overdue: days,
  awaiting_tax_invoice: false,
});

export const homeOverdue = summed([
  overdue(9, 'PT Pembangunan Kawasan Industri Terpadu Cikarang Bekasi', 33, '2275777500'),
  overdue(17, 'CV Bintang Timur Abadi', 22, '87745500'),
  overdue(19, 'PT Kencana Hotel Indonesia', 20, '25974000'),
  overdue(23, 'RS Harapan Keluarga', 13, '46453500'),
  overdue(31, 'PT Nusantara Cipta Karya', 3, '67099500'),
]);

/** One Vendor with a Tagihan that falls due on `due`. */
export const payableDue = (
  index: number,
  name: string,
  due: string,
  outstanding: string,
): Schemas['PayablesAgingVendor'] => ({
  vendor: {
    id: `0190f1d2-0000-7000-8000-00000000e1${String(index).padStart(2, '0')}`,
    code: `V-${String(index)}`,
    name,
  },
  bills: [
    {
      kind: 'AP_BILL',
      id: `0190f1d2-0000-7000-8000-00000000e2${String(index).padStart(2, '0')}`,
      number: `BILL/2026/04/00${String(index).padStart(2, '0')}`,
      vendor_bill_number: `INV-${String(index)}`,
      bill_date: '2026-03-20',
      due_date: due,
      days_overdue: 0,
      outstanding,
      bucket: 'CURRENT',
    },
  ],
  buckets: {
    current: outstanding,
    days_1_30: '0',
    days_31_60: '0',
    days_61_90: '0',
    over_90: '0',
    total: outstanding,
  },
});

export const homePayables: Schemas['PayablesAging'] = {
  as_of: '2026-04-15',
  currency: idr,
  vendors: [
    payableDue(1, 'PT Sumber Seragam Nusantara', '2026-04-17', '48600000'),
    payableDue(2, 'CV Mitra Bersih Sejahtera', '2026-04-20', '31240000'),
    payableDue(3, 'PT Asuransi Tenaga Kerja Mandiri', '2026-04-22', '64900000'),
  ],
  totals: {
    current: '186240000',
    days_1_30: '42500000',
    days_31_60: '12000000',
    days_61_90: '0',
    over_90: '8350000',
    total: '249090000',
  },
};

export const responses: Record<string, unknown> = {
  '/api/v1/search': found,
  '/api/v1/opening-receivables': summed(openingReceivables),
  '/api/v1/opening-payables': summed(openingPayables),
  '/api/v1/customer-payments': summed(customerPayments),
  '/api/v1/customer-payments/filter-options': noFilters,
  '/api/v1/credit-notes': summed(creditNotes),
  '/api/v1/credit-notes/filter-options': noFilters,
  '/api/v1/customer-refunds': summed(customerRefunds),
  '/api/v1/customer-refunds/filter-options': noFilters,
  '/api/v1/cash-receipts': summed(cashReceipts),
  '/api/v1/cash-receipts/filter-options': noFilters,
  '/api/v1/cash-disbursements': summed(cashDisbursements),
  '/api/v1/cash-disbursements/filter-options': noFilters,
  '/api/v1/cash-transfers': summed(cashTransfers),
  '/api/v1/cash-transfers/filter-options': noFilters,
  '/api/v1/ap-bills': summed(apBills),
  '/api/v1/ap-bills/filter-options': { vendors: [] },
  '/api/v1/customer-deposits': summed(customerDeposits),
  '/api/v1/customer-deposits/filter-options': { customers: [customer] },
  '/api/v1/vendor-deposits': summed(vendorDeposits),
  '/api/v1/vendor-deposits/filter-options': { vendors: [] },
  '/api/v1/vendor-withholding-certificates': vendorWithholdings,
  '/api/v1/vendor-payments': summed(vendorPayments),
  '/api/v1/vendor-payments/filter-options': { vendors: [], cash_accounts: [] },
  '/api/v1/manual-journals': withUnreversed(summed(manualJournals), 3),
  '/api/v1/invoice-handovers': handovers,
  '/api/v1/invoice-handovers/filter-options': { customers: [customer] },
  '/api/v1/invoice-handovers/form-options': handoverFormOptions,
  [`/api/v1/invoice-handovers/${handover.id}`]: handover,
  '/api/v1/me': me,
  '/api/v1/sign-in-brand': { legal_name: me.company.legal_name },
  '/api/v1/fiscal-years': fiscalYears,
  '/api/v1/sales-invoices': summed(summaries),
  '/api/v1/sales-invoices/filter-options': { customers: [customer] },
  '/api/v1/sales-invoices/form-options': formOptions,
  // The fixtures' Pelanggan has no Uang Muka.
  '/api/v1/sales-invoices/open-deposits': { items: [] },
  '/api/v1/sales-invoices/last-prices': lastPrices,
  ...Object.fromEntries(
    [submitted, unposted, worstUnposted].map(({ id }) => [
      `/api/v1/sales-invoices/${id}/review`,
      review,
    ]),
  ),
  [`/api/v1/sales-invoices/${posted.id}`]: posted,
  [`/api/v1/sales-invoices/${submitted.id}`]: submitted,
  [`/api/v1/sales-invoices/${long.id}`]: long,
  [`/api/v1/sales-invoices/${worst.id}`]: worst,
  [`/api/v1/sales-invoices/${unposted.id}`]: unposted,
  [`/api/v1/sales-invoices/${worstUnposted.id}`]: worstUnposted,
  [`/api/v1/sales-invoices/${draft.id}`]: draft,
  [`/api/v1/sales-invoices/${longDraft.id}`]: longDraft,
  [`/api/v1/sales-invoices/${worstDraft.id}`]: worstDraft,
  '/api/v1/manual-journals/form-options': { currency: idr, accounts: [], cost_centers: [] },
  '/api/v1/cash-disbursements/form-options': {
    currency: idr,
    cash_accounts: [],
    accounts: [],
    cost_centers: [],
  },
  '/api/v1/cash-transfers/form-options': {
    currency: idr,
    cash_accounts: [],
    fee_accounts: [],
    cost_centers: [],
  },
  '/api/v1/opening-receivables/form-options': { currency: idr, customers: [] },
  '/api/v1/opening-payables/form-options': { currency: idr, vendors: [] },
  [`/api/v1/customer-payments/${payment.id}`]: payment,
  [`/api/v1/vendor-payments/${vendorPayment.id}`]: vendorPayment,
  ...Object.fromEntries(waiting.map(({ api, body }) => [api, body])),
  ...Object.fromEntries(waiting.map(({ api }) => [`${api}/journal-preview`, journalPreview])),
  ...Object.fromEntries(
    [submitted, unposted, worstUnposted].map(({ id }) => [
      `/api/v1/sales-invoices/${id}/journal-preview`,
      journalPreview,
    ]),
  ),
  [`/api/v1/credit-notes/${note.id}`]: note,
  [`/api/v1/customer-refunds/${refund.id}`]: refund,
  [`/api/v1/opening-receivables/${opening.id}`]: opening,
  [`/api/v1/opening-payables/${oldPayable.id}`]: oldPayable,
  [`/api/v1/cash-receipts/${receipt.id}`]: receipt,
  [`/api/v1/cash-disbursements/${disbursement.id}`]: disbursement,
  [`/api/v1/cash-transfers/${transfer.id}`]: transfer,
  [`/api/v1/manual-journals/${journal.id}`]: journal,
  '/api/v1/customers': customers,
  '/api/v1/customers/form-options': { payment_terms: [] },
  '/api/v1/withholding-certificates': certificates,
  '/api/v1/withholding-certificates/filter-options': { customers: [customer] },
  '/api/v1/reports/unreceived-withholding-certificates': unreceived,
  '/api/v1/cash-accounts': homeCash,
  '/api/v1/reports/receivables-aging': homeAging,
  '/api/v1/reports/payables-aging': homePayables,
};
