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
  'approval_settings.read',
  'approval_settings.update',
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
  'manual_journal.approve',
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
  'invoice_handover.create',
  'invoice_handover.read',
  'invoice_handover.update',
  'invoice_handover.void',
  'bank_reconciliation.create',
  'bank_reconciliation.read',
  'bank_reconciliation.post',
  'bank_reconciliation.void',
  'customer.create',
  'customer.read',
  'customer.update',
  'vendor.create',
  'vendor.read',
  'vendor.update',
  'payment_term.create',
  'payment_term.read',
  'payment_term.update',
  'item.create',
  'item.read',
  'item.update',
  'sales_invoice.create',
  'sales_invoice.read',
  'sales_invoice.submit',
  'sales_invoice.approve',
  'sales_invoice.post',
  'sales_invoice.void',
  'customer_deposit.create',
  'customer_deposit.read',
  'customer_deposit.submit',
  'customer_deposit.approve',
  'customer_deposit.post',
  'customer_deposit.void',
  'ap_bill.create',
  'ap_bill.read',
  'ap_bill.submit',
  'ap_bill.approve',
  'ap_bill.post',
  'ap_bill.void',
  'vendor_deposit.create',
  'vendor_deposit.read',
  'vendor_deposit.submit',
  'vendor_deposit.approve',
  'vendor_deposit.post',
  'vendor_deposit.void',
  'vendor_payment.create',
  'vendor_payment.read',
  'vendor_payment.submit',
  'vendor_payment.approve',
  'vendor_payment.post',
  'vendor_payment.void',
  'opening_receivable.create',
  'opening_receivable.read',
  'opening_receivable.submit',
  'opening_receivable.approve',
  'opening_receivable.post',
  'opening_receivable.void',
  'opening_payable.create',
  'opening_payable.read',
  'opening_payable.submit',
  'opening_payable.approve',
  'opening_payable.post',
  'opening_payable.void',
  'cash_disbursement.create',
  'cash_disbursement.read',
  'cash_disbursement.submit',
  'cash_disbursement.approve',
  'cash_disbursement.post',
  'cash_disbursement.void',
  'cash_receipt.create',
  'cash_receipt.read',
  'cash_receipt.submit',
  'cash_receipt.approve',
  'cash_receipt.post',
  'cash_receipt.void',
  'cash_transfer.create',
  'cash_transfer.read',
  'cash_transfer.submit',
  'cash_transfer.approve',
  'cash_transfer.post',
  'cash_transfer.void',
  'customer_payment.create',
  'customer_payment.read',
  'customer_payment.submit',
  'customer_payment.approve',
  'customer_payment.post',
  'customer_payment.void',
  'customer_refund.create',
  'customer_refund.read',
  'customer_refund.submit',
  'customer_refund.approve',
  'customer_refund.post',
  'customer_refund.void',
  'credit_note.create',
  'credit_note.read',
  'credit_note.submit',
  'credit_note.approve',
  'credit_note.post',
  'credit_note.void',
  'withholding_certificate.read',
  'withholding_certificate.update',
  'faktur_pajak.update',
  'vendor_tax_invoice.update',
  'vendor_withholding_certificate.update',
  'role.create',
  'role.read',
  'role.update',
  'user.create',
  'user.read',
  'user.update',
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
  name: 'Siti Rahma',
  fiscal_year_start_month: 1,
  company,
  permissions: everyPermission,
  roles: [{ id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0f00', name: 'ADMINISTRATOR', is_system: true }],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const accountMappingReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e29',
  email: 'auditor.mapping@jsm.co.id',
  name: 'Auditor Mapping JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['account_mapping.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const reportReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e28',
  email: 'pembaca@jsm.co.id',
  name: 'Pembaca JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['journal_entry.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const settingsReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e20',
  email: 'keuangan@jsm.co.id',
  name: 'Keuangan JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['company_settings.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const accountReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e22',
  email: 'auditor@jsm.co.id',
  name: 'Auditor JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['account.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const costCenterReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e23',
  email: 'controller@jsm.co.id',
  name: 'Controller JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['cost_center.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const taxCodeReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e30',
  email: 'pajak@jsm.co.id',
  name: 'Pajak JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['tax_code.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const paymentTermReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e3f',
  email: 'termin@jsm.co.id',
  name: 'Termin JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['payment_term.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

/** Reads the Bukti Potong but cannot record or cancel their receipt. */
export const withholdingCertificateReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e5c',
  email: 'pajak.baca@jsm.co.id',
  name: 'Pajak Baca JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['withholding_certificate.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const cashAccountReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e31',
  email: 'kas@jsm.co.id',
  name: 'Kas JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['cash_account.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const bankReconciliationReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e32',
  email: 'auditor.bank@jsm.co.id',
  name: 'Auditor Bank JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['bank_reconciliation.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const customerReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e31',
  email: 'penjualan@jsm.co.id',
  name: 'Penjualan JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['customer.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const vendorReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0f41',
  email: 'pembaca.vendor@jsm.co.id',
  name: 'Pembaca Vendor',
  fiscal_year_start_month: 1,
  company,
  permissions: ['vendor.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const fiscalPeriodReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e24',
  email: 'auditor.pajak@jsm.co.id',
  name: 'Auditor Pajak JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['fiscal_period.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const manualJournalReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e25',
  email: 'reviewer@jsm.co.id',
  name: 'Reviewer JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['manual_journal.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const manualJournalSubmitter: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e26',
  email: 'akuntan@jsm.co.id',
  name: 'Akuntan JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['manual_journal.read', 'manual_journal.create', 'manual_journal.submit'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const manualJournalReviewer: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e27',
  email: 'pemeriksa@jsm.co.id',
  name: 'Pemeriksa JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['manual_journal.read', 'manual_journal.post'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const warehouseStaff: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e21',
  email: 'gudang@jsm.co.id',
  name: 'Gudang JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: [],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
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
  name: 'Direktur JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['financial_report.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

/** Reads the financial statements and the Buku Besar their Accounts link to. */
export const ledgerAndReportReader: Me = {
  ...reportReader,
  permissions: [...reportReader.permissions, 'financial_report.read'],
  roles: [],
};

export const itemReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e32',
  email: 'katalog@jsm.co.id',
  name: 'Katalog JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['item.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const salesInvoiceReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e33',
  email: 'piutang@jsm.co.id',
  name: 'Piutang JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['sales_invoice.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const openingReceivableReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e35',
  email: 'saldo.awal@jsm.co.id',
  name: 'Saldo Awal JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['opening_receivable.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const openingPayableReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e43',
  email: 'saldo.utang@jsm.co.id',
  name: 'Saldo Utang JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['opening_payable.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const creditNoteReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e3c',
  email: 'nota.kredit@jsm.co.id',
  name: 'Nota Kredit JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['credit_note.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const customerPaymentReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e3b',
  email: 'penerimaan@jsm.co.id',
  name: 'Penerimaan JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['customer_payment.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const vendorPaymentReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e3c',
  email: 'kasir@jsm.co.id',
  name: 'Kasir JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['vendor_payment.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const customerRefundReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e3c',
  email: 'pengembalian@jsm.co.id',
  name: 'Pengembalian JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['customer_refund.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const cashDisbursementReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e36',
  email: 'kas.keluar@jsm.co.id',
  name: 'Kas Keluar JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['cash_disbursement.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const cashReceiptReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e37',
  email: 'kas.masuk@jsm.co.id',
  name: 'Kas Masuk JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['cash_receipt.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const cashTransferReader: Me = {
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e3a',
  email: 'transfer.kas@jsm.co.id',
  name: 'Transfer Kas JSM',
  fiscal_year_start_month: 1,
  company,
  permissions: ['cash_transfer.read'],
  roles: [],
  uses_cost_centers: true,
  forbid_posting_own_submission: false,
  must_change_password: false,
};

export const permissionDenied = {
  type: 'about:blank',
  title: 'Forbidden',
  status: 403,
  code: 'PERMISSION_DENIED',
} as const;

/**
 * Signed in as `before` until `revoke`, from when /me answers `after`. `reads` counts the
 * requests for /me.
 */
export function revocablePermissions(before: Me, after: () => Response | Me) {
  let revoked = false;
  let reads = 0;
  return {
    handler: http.get('/api/v1/me', ({ response }) => {
      reads += 1;
      const answer = revoked ? after() : before;
      return answer instanceof Response ? response.untyped(answer) : response(200).json(answer);
    }),
    revoke: () => {
      revoked = true;
    },
    reads: () => reads,
  };
}

export function without(me: Me, ...revoked: Permission[]): Me {
  return { ...me, permissions: me.permissions.filter((held) => !revoked.includes(held)) };
}

/** The User's own button in the bar, named after them and their Role. */
export const accountButton = new RegExp(`^${admin.name},`);
