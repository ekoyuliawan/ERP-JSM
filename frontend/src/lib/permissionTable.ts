// Where each Permission of the contract sits in the table of a Role (spec #390): one row per page,
// grouped as the menu groups them. A Permission with no place fails `tsc` (permissionTable.typetest.ts).
import type { Permission } from './api/client.ts';
import { messages } from './messages/index.ts';

const nav = messages.nav;
const text = messages.roles;

/** The columns, in order. */
export const permissionActions = [
  'read',
  'create',
  'update',
  'submit',
  'approve',
  'post',
  'void',
] as const;

export type PermissionAction = (typeof permissionActions)[number];

export interface PermissionRow<P extends Permission = Permission> {
  label: string;
  permissions: readonly P[];
  /** What a Permission of the row means beyond its column's name. */
  note?: string;
  /** Stands under the row above it, as part of that page. */
  nested?: boolean;
  /** A master record's page; the other rows of a module that has both are its documents. */
  master?: boolean;
}

function row<const P extends Permission>(
  label: string,
  permissions: readonly P[],
  extra: Pick<PermissionRow, 'note' | 'nested' | 'master'> = {},
): PermissionRow<P> {
  return { label, permissions, ...extra };
}

const sourceDocument = { note: text.documentNote };
const master = { master: true };

export interface PermissionGroup {
  module: string;
  rows: readonly PermissionRow[];
}

export const permissionGroups = [
  {
    module: nav.sales,
    rows: [
      row(
        nav.salesInvoices,
        [
          'sales_invoice.read',
          'sales_invoice.create',
          'sales_invoice.submit',
          'sales_invoice.approve',
          'sales_invoice.post',
          'sales_invoice.void',
        ],
        sourceDocument,
      ),
      row(text.taxInvoiceNumber, ['faktur_pajak.update'], { nested: true }),
      row(
        nav.customerDeposits,
        [
          'customer_deposit.read',
          'customer_deposit.create',
          'customer_deposit.submit',
          'customer_deposit.approve',
          'customer_deposit.post',
          'customer_deposit.void',
        ],
        sourceDocument,
      ),
      row(nav.invoiceHandovers, [
        'invoice_handover.read',
        'invoice_handover.create',
        'invoice_handover.update',
        'invoice_handover.void',
      ]),
      row(
        nav.customerPayments,
        [
          'customer_payment.read',
          'customer_payment.create',
          'customer_payment.submit',
          'customer_payment.approve',
          'customer_payment.post',
          'customer_payment.void',
        ],
        sourceDocument,
      ),
      row(
        nav.creditNotes,
        [
          'credit_note.read',
          'credit_note.create',
          'credit_note.submit',
          'credit_note.approve',
          'credit_note.post',
          'credit_note.void',
        ],
        sourceDocument,
      ),
      row(
        nav.customerRefunds,
        [
          'customer_refund.read',
          'customer_refund.create',
          'customer_refund.submit',
          'customer_refund.approve',
          'customer_refund.post',
          'customer_refund.void',
        ],
        sourceDocument,
      ),
      row(
        nav.withholdingCertificates,
        ['withholding_certificate.read', 'withholding_certificate.update'],
        { note: text.withholdingCertificateNote },
      ),
      row(
        nav.openingReceivables,
        [
          'opening_receivable.read',
          'opening_receivable.create',
          'opening_receivable.submit',
          'opening_receivable.approve',
          'opening_receivable.post',
          'opening_receivable.void',
        ],
        sourceDocument,
      ),
      row(nav.customers, ['customer.read', 'customer.create', 'customer.update'], master),
      row(nav.items, ['item.read', 'item.create', 'item.update'], master),
    ],
  },
  {
    module: nav.purchasing,
    rows: [
      row(
        nav.apBills,
        [
          'ap_bill.read',
          'ap_bill.create',
          'ap_bill.submit',
          'ap_bill.approve',
          'ap_bill.post',
          'ap_bill.void',
        ],
        sourceDocument,
      ),
      row(text.vendorTaxInvoiceNumber, ['vendor_tax_invoice.update'], { nested: true }),
      row(text.vendorWithholding, ['vendor_withholding_certificate.update'], { nested: true }),
      row(
        nav.vendorDeposits,
        [
          'vendor_deposit.read',
          'vendor_deposit.create',
          'vendor_deposit.submit',
          'vendor_deposit.approve',
          'vendor_deposit.post',
          'vendor_deposit.void',
        ],
        sourceDocument,
      ),
      row(
        nav.vendorPayments,
        [
          'vendor_payment.read',
          'vendor_payment.create',
          'vendor_payment.submit',
          'vendor_payment.approve',
          'vendor_payment.post',
          'vendor_payment.void',
        ],
        sourceDocument,
      ),
      row(
        nav.openingPayables,
        [
          'opening_payable.read',
          'opening_payable.create',
          'opening_payable.submit',
          'opening_payable.approve',
          'opening_payable.post',
          'opening_payable.void',
        ],
        sourceDocument,
      ),
      row(nav.vendors, ['vendor.read', 'vendor.create', 'vendor.update'], master),
    ],
  },
  {
    module: nav.cashAndBank,
    rows: [
      row(
        nav.cashReceipts,
        [
          'cash_receipt.read',
          'cash_receipt.create',
          'cash_receipt.submit',
          'cash_receipt.approve',
          'cash_receipt.post',
          'cash_receipt.void',
        ],
        sourceDocument,
      ),
      row(
        nav.cashDisbursements,
        [
          'cash_disbursement.read',
          'cash_disbursement.create',
          'cash_disbursement.submit',
          'cash_disbursement.approve',
          'cash_disbursement.post',
          'cash_disbursement.void',
        ],
        sourceDocument,
      ),
      row(
        nav.cashTransfers,
        [
          'cash_transfer.read',
          'cash_transfer.create',
          'cash_transfer.submit',
          'cash_transfer.approve',
          'cash_transfer.post',
          'cash_transfer.void',
        ],
        sourceDocument,
      ),
      row(
        nav.bankReconciliations,
        [
          'bank_reconciliation.read',
          'bank_reconciliation.create',
          'bank_reconciliation.post',
          'bank_reconciliation.void',
        ],
        { note: text.bankReconciliationNote },
      ),
      row(
        nav.cashAccounts,
        ['cash_account.read', 'cash_account.create', 'cash_account.update'],
        master,
      ),
    ],
  },
  {
    module: nav.finance,
    rows: [
      row(
        nav.manualJournals,
        [
          'manual_journal.read',
          'manual_journal.create',
          'manual_journal.submit',
          'manual_journal.approve',
          'manual_journal.post',
          'manual_journal.void',
        ],
        sourceDocument,
      ),
      row(nav.chartOfAccounts, ['account.read', 'account.create', 'account.update'], master),
      row(
        nav.costCenters,
        ['cost_center.read', 'cost_center.create', 'cost_center.update'],
        master,
      ),
      row(nav.taxCodes, ['tax_code.read', 'tax_code.create', 'tax_code.update'], master),
      row(
        nav.paymentTerms,
        ['payment_term.read', 'payment_term.create', 'payment_term.update'],
        master,
      ),
      row(nav.fiscalYears, ['fiscal_period.read', 'fiscal_period.create', 'fiscal_period.update'], {
        note: text.fiscalYearNote,
        master: true,
      }),
      row(nav.accountMappings, ['account_mapping.read', 'account_mapping.update'], master),
    ],
  },
  {
    module: nav.reports,
    rows: [
      row(text.statements, ['financial_report.read']),
      row(text.ledgers, ['journal_entry.read']),
    ],
  },
  {
    module: nav.settings,
    rows: [row(nav.companySettings, ['company_settings.read', 'company_settings.update'])],
  },
] as const;

/** Held by ADMINISTRATOR alone (ADR 0020), so the table has no place for them. */
export type AdministratorOnly = Extract<
  Permission,
  `user.${string}` | `role.${string}` | `approval_settings.${string}`
>;

type Placed = (typeof permissionGroups)[number]['rows'][number]['permissions'][number];

/** `true` while every Permission of All has a place, otherwise the ones without. */
export type EveryPermissionPlaced<All extends string = Permission> = [
  Exclude<All, Placed | AdministratorOnly>,
] extends [never]
  ? true
  : Exclude<All, Placed | AdministratorOnly>;

export const everyPermissionPlaced: EveryPermissionPlaced = true;

/** Where a tax number is kept: the document whose read its Permission needs. */
const keptOn: Partial<Record<string, string>> = {
  faktur_pajak: 'sales_invoice',
  vendor_tax_invoice: 'ap_bill',
  vendor_withholding_certificate: 'ap_bill',
};

/** The read a Role needs beside `permission`. */
function neededBy(permission: Permission): Permission {
  const [resource = ''] = permission.split('.');
  return `${keptOn[resource] ?? resource}.read` as Permission;
}

/**
 * The Permissions after `permission` is ticked, which ticks the read it needs, or cleared, which
 * clears whatever needs it. The list stays sorted, the order the form compares it in.
 */
export function withPermission(
  held: readonly Permission[],
  permission: Permission,
  ticked: boolean,
): Permission[] {
  if (ticked) {
    return [...new Set([...held, permission, neededBy(permission)])].sort();
  }
  return held.filter((other) => other !== permission && neededBy(other) !== permission);
}

/** The rows whose Lihat `held` needs and lacks, as the table names them. */
export function rowsMissingRead(held: readonly Permission[]): string[] {
  const missing = new Set(held.map(neededBy).filter((read) => !held.includes(read)));
  return permissionGroups.flatMap((group) =>
    group.rows.flatMap((each) =>
      each.permissions.some((permission: Permission) => missing.has(permission))
        ? [each.label]
        : [],
    ),
  );
}
