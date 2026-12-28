// The one catalogue of where a User can go. The menu, the mark on the page open now, the
// breadcrumb, and the tab title all read it, so a page is listed once.
import { linkOptions } from '@tanstack/react-router';

import type { Me, Permission } from './api/client';
import { messages } from './messages';
import { can, canAny, payablesAgingPermissions, receivablesAgingPermissions } from './permissions';
import {
  apBills,
  vendorDeposits,
  cashDisbursements,
  cashReceipts,
  cashTransfers,
  creditNotes,
  customerDeposits,
  customerPayments,
  vendorPayments,
  customerRefunds,
  documentPermission,
  manualJournals,
  openingPayables,
  openingReceivables,
  salesInvoices,
  type Destination,
  type SourceDocumentAdapter,
} from './sourceDocuments';

export interface NavPage {
  label: string;
  to: Destination;
  /** Any one of them opens the page; a page with none is open to every signed-in User. */
  permissions: readonly Permission[];
  /** A document or report people work with, or the records those are made of. */
  kind: 'document' | 'master';
  /** The way to a new document of this page, with what it takes to make one. */
  create?: { label: string; to: Destination; permission: Permission };
}

export interface NavModule {
  label: string;
  pages: readonly NavPage[];
}

const nav = messages.nav;

export const homePage = { label: nav.home, to: linkOptions({ to: '/' }) };

function page(
  kind: NavPage['kind'],
  label: string,
  to: Destination,
  ...permissions: readonly Permission[]
): NavPage {
  return { kind, label, to, permissions };
}

/** The page of a Source Document, whose routes and Permissions its adapter already holds. */
function documentPage(
  document: SourceDocumentAdapter<unknown>,
  label: string,
  createLabel: string,
): NavPage {
  return {
    ...page('document', label, document.routes.list, documentPermission(document, 'read')),
    create: {
      label: createLabel,
      to: document.routes.create,
      permission: documentPermission(document, 'create'),
    },
  };
}

export const navModules: readonly NavModule[] = [
  {
    label: nav.sales,
    pages: [
      documentPage(salesInvoices, nav.salesInvoices, messages.salesInvoices.create),
      documentPage(customerDeposits, nav.customerDeposits, messages.customerDeposits.create),
      {
        ...page(
          'document',
          nav.invoiceHandovers,
          linkOptions({ to: '/sales/invoice-handovers' }),
          'invoice_handover.read',
        ),
        create: {
          label: messages.invoiceHandovers.create,
          to: linkOptions({ to: '/sales/invoice-handovers/new' }),
          permission: 'invoice_handover.create',
        },
      },
      documentPage(customerPayments, nav.customerPayments, messages.customerPayments.create),
      documentPage(creditNotes, nav.creditNotes, messages.creditNotes.create),
      documentPage(customerRefunds, nav.customerRefunds, messages.customerRefunds.create),
      page(
        'document',
        nav.withholdingCertificates,
        linkOptions({ to: '/sales/withholding-certificates' }),
        'withholding_certificate.read',
      ),
      documentPage(openingReceivables, nav.openingReceivables, messages.openingReceivables.create),
      page('master', nav.customers, linkOptions({ to: '/sales/customers' }), 'customer.read'),
      page('master', nav.items, linkOptions({ to: '/sales/items' }), 'item.read'),
    ],
  },
  {
    label: nav.purchasing,
    pages: [
      documentPage(apBills, nav.apBills, messages.apBills.create),
      documentPage(vendorDeposits, nav.vendorDeposits, messages.vendorDeposits.create),
      documentPage(vendorPayments, nav.vendorPayments, messages.vendorPayments.create),
      page(
        'document',
        nav.vendorWithholdings,
        linkOptions({ to: '/purchasing/withholding-certificates' }),
        'ap_bill.read',
      ),
      documentPage(openingPayables, nav.openingPayables, messages.openingPayables.create),
      page('master', nav.vendors, linkOptions({ to: '/purchasing/vendors' }), 'vendor.read'),
    ],
  },
  {
    label: nav.cashAndBank,
    pages: [
      documentPage(cashReceipts, nav.cashReceipts, messages.cashReceipts.create),
      documentPage(cashDisbursements, nav.cashDisbursements, messages.cashDisbursements.create),
      documentPage(cashTransfers, nav.cashTransfers, messages.cashTransfers.create),
      page(
        'document',
        nav.bankReconciliations,
        linkOptions({ to: '/cash-bank/reconciliations' }),
        'bank_reconciliation.read',
      ),
      page(
        'master',
        nav.cashAccounts,
        linkOptions({ to: '/cash-bank/accounts' }),
        'cash_account.read',
      ),
    ],
  },
  {
    label: nav.finance,
    pages: [
      documentPage(manualJournals, nav.manualJournals, messages.manualJournals.create),
      page('master', nav.chartOfAccounts, linkOptions({ to: '/finance/accounts' }), 'account.read'),
      page(
        'master',
        nav.costCenters,
        linkOptions({ to: '/finance/cost-centers' }),
        'cost_center.read',
      ),
      page('master', nav.taxCodes, linkOptions({ to: '/finance/tax-codes' }), 'tax_code.read'),
      page(
        'master',
        nav.paymentTerms,
        linkOptions({ to: '/sales/payment-terms' }),
        'payment_term.read',
      ),
      page(
        'master',
        nav.fiscalYears,
        linkOptions({ to: '/finance/fiscal-years' }),
        'fiscal_period.read',
      ),
      page(
        'master',
        nav.accountMappings,
        linkOptions({ to: '/finance/account-mappings' }),
        'account_mapping.read',
      ),
    ],
  },
  {
    label: nav.reports,
    pages: [
      page(
        'document',
        nav.profitAndLoss,
        linkOptions({ to: '/finance/profit-and-loss' }),
        'financial_report.read',
      ),
      page(
        'document',
        nav.balanceSheet,
        linkOptions({ to: '/finance/balance-sheet' }),
        'financial_report.read',
      ),
      page(
        'document',
        nav.cashFlow,
        linkOptions({ to: '/finance/cash-flow' }),
        'financial_report.read',
      ),
      page(
        'document',
        nav.vatReport,
        linkOptions({ to: '/finance/vat-report' }),
        'financial_report.read',
      ),
      page(
        'document',
        nav.trialBalance,
        linkOptions({ to: '/finance/trial-balance' }),
        'journal_entry.read',
      ),
      page(
        'document',
        nav.generalLedger,
        linkOptions({ to: '/finance/general-ledger' }),
        'journal_entry.read',
      ),
      page(
        'document',
        nav.receivablesAging,
        linkOptions({ to: '/sales/receivables-aging' }),
        ...receivablesAgingPermissions,
      ),
      page(
        'document',
        nav.payablesAging,
        linkOptions({ to: '/purchasing/payables-aging' }),
        ...payablesAgingPermissions,
      ),
    ],
  },
  {
    label: nav.settings,
    pages: [
      page(
        'master',
        nav.companySettings,
        linkOptions({ to: '/settings/company' }),
        'company_settings.read',
      ),
      page('master', nav.users, linkOptions({ to: '/settings/users' }), 'user.read'),
      page('master', nav.roles, linkOptions({ to: '/settings/roles' }), 'role.read'),
      page('master', nav.health, linkOptions({ to: '/settings/health' })),
    ],
  },
];

/** The catalogue me may see: no page me cannot open, no create me may not do, no empty module. */
export function modulesFor(me: Me): NavModule[] {
  return navModules.flatMap((module) => {
    const pages = module.pages
      .filter((entry) => entry.permissions.length === 0 || canAny(me, entry.permissions))
      .map(({ create, ...entry }) =>
        create !== undefined && can(me, create.permission) ? { ...entry, create } : entry,
      );
    return pages.length === 0 ? [] : [{ ...module, pages }];
  });
}

/** The page a path is, or is nested under: a list's form and detail belong to the list. */
export function findPage(modules: readonly NavModule[], pathname: string) {
  for (const module of modules) {
    const found = module.pages.find(
      ({ to }) => pathname === to.to || pathname.startsWith(`${to.to}/`),
    );
    if (found !== undefined) {
      return { module, page: found, nested: pathname !== found.to.to };
    }
  }
  return undefined;
}

/** What the browser's tab is called for the page or document named. */
export function tabTitle(name: string | undefined): string {
  return name === undefined ? messages.appName : `${name} · ${messages.appName}`;
}
