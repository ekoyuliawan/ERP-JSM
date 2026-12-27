// What the API answers when a check says nothing else.
import {
  type Schemas,
  account,
  customer,
  draft,
  formOptions,
  idr,
  me,
  posted,
  submitted,
  summaries,
  user,
} from '../fixtures.ts';
import { long, longDraft, unposted, worst, worstDraft, worstUnposted } from './invoices.ts';
import { certificates, customers, unreceived } from './records.ts';
import {
  apBills,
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
  opening,
  openingReceivables,
  payment,
  receipt,
  refund,
  transfer,
  waiting,
} from './documents.ts';

export const oneRow = (items: unknown[]) => ({ items, total: items.length });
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
export const homeAging = owed(
  ['398490000', '178071750', '58830000', '0', '27750000', '663141750'],
  '8880000',
  '654261750',
);

export const responses: Record<string, unknown> = {
  '/api/v1/opening-receivables': oneRow(openingReceivables),
  '/api/v1/customer-payments': oneRow(customerPayments),
  '/api/v1/customer-payments/filter-options': noFilters,
  '/api/v1/credit-notes': oneRow(creditNotes),
  '/api/v1/credit-notes/filter-options': noFilters,
  '/api/v1/customer-refunds': oneRow(customerRefunds),
  '/api/v1/customer-refunds/filter-options': noFilters,
  '/api/v1/cash-receipts': oneRow(cashReceipts),
  '/api/v1/cash-receipts/filter-options': noFilters,
  '/api/v1/cash-disbursements': oneRow(cashDisbursements),
  '/api/v1/cash-disbursements/filter-options': noFilters,
  '/api/v1/cash-transfers': oneRow(cashTransfers),
  '/api/v1/cash-transfers/filter-options': noFilters,
  '/api/v1/ap-bills': oneRow(apBills),
  '/api/v1/ap-bills/filter-options': { vendors: [] },
  '/api/v1/manual-journals': oneRow(manualJournals),
  '/api/v1/me': me,
  '/api/v1/sales-invoices': { items: summaries, total: summaries.length },
  '/api/v1/sales-invoices/filter-options': { customers: [customer] },
  '/api/v1/sales-invoices/form-options': formOptions,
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
  [`/api/v1/customer-payments/${payment.id}`]: payment,
  ...Object.fromEntries(waiting.map(({ api, body }) => [api, body])),
  [`/api/v1/credit-notes/${note.id}`]: note,
  [`/api/v1/customer-refunds/${refund.id}`]: refund,
  [`/api/v1/opening-receivables/${opening.id}`]: opening,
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
};
