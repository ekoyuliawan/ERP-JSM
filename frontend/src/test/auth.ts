import type { Me, Permission } from '../lib/api/client';
import { http } from './server';

/** The Instance every test User belongs to, as the kop of a printed report names it. */
export const company: Me['company'] = {
  legal_name: 'PT Jaya Sentosa Makmur',
  npwp: '0123456789012345',
  address: 'Jl. Industri No. 7, Bekasi',
  payment_instructions: 'Transfer ke BCA 123-456-7890\na.n. PT Jaya Sentosa Makmur',
};

/** Every Permission of the OpenAPI contract; one added there fails `tsc -b` until listed here. */
export const everyPermission = [
  'company_settings.read',
  'company_settings.update',
  'account.create',
  'account.read',
  'account.update',
  'cost_center.create',
  'cost_center.read',
  'cost_center.update',
  'fiscal_period.create',
  'fiscal_period.read',
  'fiscal_period.update',
  'manual_journal.create',
  'manual_journal.read',
  'manual_journal.submit',
  'manual_journal.post',
  'manual_journal.void',
  'journal_entry.read',
  'account_mapping.read',
  'account_mapping.update',
  'financial_report.read',
  'tax_code.create',
  'tax_code.read',
  'tax_code.update',
  'cash_account.create',
  'cash_account.read',
  'cash_account.update',
  'bank_reconciliation.create',
  'bank_reconciliation.read',
  'bank_reconciliation.post',
  'bank_reconciliation.void',
  'customer.create',
  'customer.read',
  'customer.update',
  'payment_term.create',
  'payment_term.read',
  'payment_term.update',
  'item.create',
  'item.read',
  'item.update',
  'sales_invoice.create',
  'sales_invoice.read',
  'sales_invoice.submit',
  'sales_invoice.post',
  'sales_invoice.void',
  'opening_receivable.create',
  'opening_receivable.read',
  'opening_receivable.submit',
  'opening_receivable.post',
  'opening_receivable.void',
  'cash_disbursement.create',
  'cash_disbursement.read',
  'cash_disbursement.submit',
  'cash_disbursement.post',
  'cash_disbursement.void',
  'cash_receipt.create',
  'cash_receipt.read',
  'cash_receipt.submit',
  'cash_receipt.post',
  'cash_receipt.void',
  'cash_transfer.create',
  'cash_transfer.read',
  'cash_transfer.submit',
  'cash_transfer.post',
  'cash_transfer.void',
  'customer_payment.create',
  'customer_payment.read',
  'customer_payment.submit',
  'customer_payment.post',
  'customer_payment.void',
  'customer_refund.create',
  'customer_refund.read',
  'customer_refund.submit',
  'customer_refund.post',
  'customer_refund.void',
  'credit_note.create',
  'credit_note.read',
  'credit_note.submit',
  'credit_note.post',
  'credit_note.void',
  'withholding_certificate.read',
  'withholding_certificate.update',
  'faktur_pajak.update',
] satisfies Permission[];

/** `true` while everyPermission lists every member of All, otherwise the members it leaves out. */
export type EveryPermissionListed<All extends string = Permission> = [
  Exclude<All, (typeof everyPermission)[number]>,
] extends [never]
  ? true
  : Exclude<All, (typeof everyPermission)[number]>;

export const everyPermissionListed: EveryPermissionListed = true;

/** Holds every Permission, so no test needs a User of its own just to reach an action. */
export const admin: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e1f',
  email: 'admin@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: everyPermission,
};

export const accountMappingReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e29',
  email: 'auditor.mapping@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['account_mapping.read'],
};

export const reportReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e28',
  email: 'pembaca@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['journal_entry.read'],
};

export const settingsReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e20',
  email: 'keuangan@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['company_settings.read'],
};

export const accountReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e22',
  email: 'auditor@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['account.read'],
};

export const costCenterReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e23',
  email: 'controller@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['cost_center.read'],
};

export const taxCodeReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e30',
  email: 'pajak@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['tax_code.read'],
};

export const paymentTermReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e3f',
  email: 'termin@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['payment_term.read'],
};

/** Reads the Bukti Potong but cannot record or cancel their receipt. */
export const withholdingCertificateReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e5c',
  email: 'pajak.baca@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['withholding_certificate.read'],
};

export const cashAccountReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e31',
  email: 'kas@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['cash_account.read'],
};

export const bankReconciliationReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e32',
  email: 'auditor.bank@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['bank_reconciliation.read'],
};

export const customerReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e31',
  email: 'penjualan@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['customer.read'],
};

export const fiscalPeriodReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e24',
  email: 'auditor.pajak@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['fiscal_period.read'],
};

export const manualJournalReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e25',
  email: 'reviewer@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['manual_journal.read'],
};

export const manualJournalSubmitter: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e26',
  email: 'akuntan@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['manual_journal.read', 'manual_journal.create', 'manual_journal.submit'],
};

export const manualJournalReviewer: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e27',
  email: 'pemeriksa@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['manual_journal.read', 'manual_journal.post'],
};

export const warehouseStaff: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e21',
  email: 'gudang@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: [],
};

export function signedInAs(me: Me) {
  return http.get('/api/v1/me', ({ response }) => response(200).json(me));
}

export const signedIn = signedInAs(admin);

export const unauthenticated = {
  type: 'about:blank',
  title: 'Unauthorized',
  status: 401,
  code: 'UNAUTHENTICATED',
} as const;

export const signedOut = http.get('/api/v1/me', ({ response }) =>
  response(401).json(unauthenticated),
);

export const healthy = http.get('/healthz', ({ response }) =>
  response(200).json({ status: 'ok', database: 'ok' }),
);

export const financialReportReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e30',
  email: 'direktur@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['financial_report.read'],
};

export const itemReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e32',
  email: 'katalog@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['item.read'],
};

export const salesInvoiceReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e33',
  email: 'piutang@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['sales_invoice.read'],
};

export const openingReceivableReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e35',
  email: 'saldo.awal@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['opening_receivable.read'],
};

export const creditNoteReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e3c',
  email: 'nota.kredit@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['credit_note.read'],
};

export const customerPaymentReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e3b',
  email: 'penerimaan@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['customer_payment.read'],
};

export const customerRefundReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e3c',
  email: 'pengembalian@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['customer_refund.read'],
};

export const cashDisbursementReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e36',
  email: 'kas.keluar@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['cash_disbursement.read'],
};

export const cashReceiptReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e37',
  email: 'kas.masuk@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['cash_receipt.read'],
};

export const cashTransferReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e3a',
  email: 'transfer.kas@jsm.co.id',
  fiscal_year_start_month: 1,
  company,
  permissions: ['cash_transfer.read'],
};
