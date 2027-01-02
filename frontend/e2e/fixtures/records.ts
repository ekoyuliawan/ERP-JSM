// Records of the masters-like pages: Pelanggan, Bukti Potong, and Rekonsiliasi Bank.
import { type Schemas, account, customer, idr, posted, user } from '../fixtures.ts';

export const customers: Schemas['CustomerPage'] = {
  items: [true, false].map((active) => ({
    id: `0190f1d2-0000-7000-8000-0000000c000${active ? '1' : '2'}`,
    code: active ? 'SINAR' : 'LAMA',
    name: active ? 'PT Sinar Jaya' : 'CV Lama',
    billing_address: 'Jl. Gatot Subroto 1, Jakarta',
    payment_term: { id: '0190f1d2-0000-7000-8000-0000000d0030', name: 'Net 30', net_days: 30 },
    withholds_pph23: false,
    vat_collector: 'NONE',
    is_active: active,
    version: 1,
    created_at: '2026-01-05T02:00:00Z',
    created_by: user,
    updated_at: '2026-03-10T02:00:00Z',
    updated_by: user,
  })),
  total: 2,
};

export const certificates: Schemas['WithholdingCertificatePage'] = {
  items: (['PENDING', 'RECEIVED'] as const).map((status, index) => ({
    id: `0190f1d2-0000-7000-8000-0000000e000${String(index + 1)}`,
    customer,
    customer_payment: { id: '0190f1d2-0000-7000-8000-0000000f0001', number: 'PAY/2026/03/0001' },
    invoice: { kind: 'SALES_INVOICE', id: posted.id, number: 'INV/2026/03/0003' },
    amount: '240000',
    withheld_date: '2026-03-20',
    status,
    number: status === 'RECEIVED' ? 'BP-0001' : null,
    received_date: status === 'RECEIVED' ? '2026-03-25' : null,
    received_at: status === 'RECEIVED' ? '2026-03-25T02:00:00Z' : null,
    previous_numbers: [],
  })),
  total: 2,
  total_amount: '480000',
  currency: idr,
};

export const aging: Schemas['UnreceivedWithholdingCertificateAging'] = {
  count: 1,
  total: '240000',
  age_0_30: '240000',
  age_31_60: '0',
  age_61_90: '0',
  age_over_90: '0',
};

export const unreceived: Schemas['UnreceivedWithholdingCertificates'] = {
  as_of: '2026-04-15',
  currency: idr,
  rows: [{ customer, aging }],
  totals: aging,
};

export const bankAccount: Schemas['CashMovementCashAccount'] = {
  id: '0190f1d2-0000-7000-8000-0000000a0001',
  code: 'BCA',
  name: 'BCA Operasional',
  kind: 'BANK',
  account: account('1102', 'Bank BCA'),
  allow_overdraft: false,
  is_active: true,
};

export const reconciliationSummary: Schemas['BankReconciliationSummary'] = {
  id: '0190f1d2-0000-7000-8000-0000000d0001',
  cash_account: bankAccount,
  statement_date: '2026-03-31',
  statement_balance: '1284990000.5',
  status: 'DRAFT',
  version: 1,
};

/** A Draf with 60 lines, more than a window holds. */
export const reconciliation: Schemas['BankReconciliation'] = {
  id: reconciliationSummary.id,
  cash_account: bankAccount,
  statement_date: '2026-03-31',
  statement_balance: reconciliationSummary.statement_balance,
  status: 'DRAFT',
  book_balance: '1201500000',
  receipts_in_transit: '0',
  payments_in_transit: '0',
  difference: '83490000.5',
  lines: Array.from({ length: 60 }, (_, index) => ({
    id: `0190f1d2-0000-7000-8000-000000c${String(index + 1).padStart(5, '0')}`,
    entry_date: '2026-03-20',
    source_type: 'MANUAL_JOURNAL',
    source_number: `JV/2026/03/${String(index + 1).padStart(4, '0')}`,
    description: 'Pembayaran jasa keamanan gudang Cakung bulan Maret 2026',
    side: index % 2 === 0 ? 'DEBIT' : 'CREDIT',
    amount: '12500000',
    is_ticked: false,
  })),
  currency: idr,
  version: 1,
  updated_at: '2026-04-01T02:00:00Z',
  updated_by: user,
};
