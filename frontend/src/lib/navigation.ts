// The one catalogue of where a User can go. The menu, the mark on the page open now, the
// breadcrumb, and the tab title all read it, so a page is listed once.
import type { Icon as PhosphorIcon } from '@phosphor-icons/react';
import { HandArrowDownIcon } from '@phosphor-icons/react/dist/csr/HandArrowDown';
import { HandArrowUpIcon } from '@phosphor-icons/react/dist/csr/HandArrowUp';
import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { ArrowsLeftRightIcon } from '@phosphor-icons/react/dist/csr/ArrowsLeftRight';
import { ArrowsDownUpIcon } from '@phosphor-icons/react/dist/csr/ArrowsDownUp';
import { BankIcon } from '@phosphor-icons/react/dist/csr/Bank';
import { BookOpenIcon } from '@phosphor-icons/react/dist/csr/BookOpen';
import { BooksIcon } from '@phosphor-icons/react/dist/csr/Books';
import { BuildingsIcon } from '@phosphor-icons/react/dist/csr/Buildings';
import { CalculatorIcon } from '@phosphor-icons/react/dist/csr/Calculator';
import { CalendarCheckIcon } from '@phosphor-icons/react/dist/csr/CalendarCheck';
import { CalendarDotsIcon } from '@phosphor-icons/react/dist/csr/CalendarDots';
import { CertificateIcon } from '@phosphor-icons/react/dist/csr/Certificate';
import { ChartBarIcon } from '@phosphor-icons/react/dist/csr/ChartBar';
import { ChartLineUpIcon } from '@phosphor-icons/react/dist/csr/ChartLineUp';
import { ClipboardTextIcon } from '@phosphor-icons/react/dist/csr/ClipboardText';
import { ClockCountdownIcon } from '@phosphor-icons/react/dist/csr/ClockCountdown';
import { ClockCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ClockCounterClockwise';
import { CreditCardIcon } from '@phosphor-icons/react/dist/csr/CreditCard';
import { FileMinusIcon } from '@phosphor-icons/react/dist/csr/FileMinus';
import { GearSixIcon } from '@phosphor-icons/react/dist/csr/GearSix';
import { HandCoinsIcon } from '@phosphor-icons/react/dist/csr/HandCoins';
import { HandshakeIcon } from '@phosphor-icons/react/dist/csr/Handshake';
import { HeartbeatIcon } from '@phosphor-icons/react/dist/csr/Heartbeat';
import { HourglassMediumIcon } from '@phosphor-icons/react/dist/csr/HourglassMedium';
import { HouseIcon } from '@phosphor-icons/react/dist/csr/House';
import { FileTextIcon } from '@phosphor-icons/react/dist/csr/FileText';
import { InvoiceIcon } from '@phosphor-icons/react/dist/csr/Invoice';
import { ListChecksIcon } from '@phosphor-icons/react/dist/csr/ListChecks';
import { NotebookIcon } from '@phosphor-icons/react/dist/csr/Notebook';
import { PackageIcon } from '@phosphor-icons/react/dist/csr/Package';
import { PathIcon } from '@phosphor-icons/react/dist/csr/Path';
import { PercentIcon } from '@phosphor-icons/react/dist/csr/Percent';
import { PiggyBankIcon } from '@phosphor-icons/react/dist/csr/PiggyBank';
import { ReceiptIcon } from '@phosphor-icons/react/dist/csr/Receipt';
import { ScalesIcon } from '@phosphor-icons/react/dist/csr/Scales';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/csr/ShieldCheck';
import { ShoppingCartIcon } from '@phosphor-icons/react/dist/csr/ShoppingCart';
import { StorefrontIcon } from '@phosphor-icons/react/dist/csr/Storefront';
import { TargetIcon } from '@phosphor-icons/react/dist/csr/Target';
import { TreeStructureIcon } from '@phosphor-icons/react/dist/csr/TreeStructure';
import { UserCircleIcon } from '@phosphor-icons/react/dist/csr/UserCircle';
import { UsersThreeIcon } from '@phosphor-icons/react/dist/csr/UsersThree';
import { WalletIcon } from '@phosphor-icons/react/dist/csr/Wallet';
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
  /** Stands beside its name wherever the page is offered, and beside its title. */
  Icon: PhosphorIcon;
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
  Icon: PhosphorIcon;
  pages: readonly NavPage[];
}

const nav = messages.nav;

export const homePage = { label: nav.home, Icon: HouseIcon, to: linkOptions({ to: '/' }) };

function page(
  kind: NavPage['kind'],
  Icon: PhosphorIcon,
  label: string,
  to: Destination,
  ...permissions: readonly Permission[]
): NavPage {
  return { kind, Icon, label, to, permissions };
}

/** The page of a Source Document, whose routes and Permissions its adapter already holds. */
function documentPage(
  document: SourceDocumentAdapter<unknown>,
  Icon: PhosphorIcon,
  label: string,
  createLabel: string,
): NavPage {
  return {
    ...page('document', Icon, label, document.routes.list, documentPermission(document, 'read')),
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
    Icon: StorefrontIcon,
    pages: [
      documentPage(salesInvoices, FileTextIcon, nav.salesInvoices, messages.salesInvoices.create),
      documentPage(
        customerDeposits,
        PiggyBankIcon,
        nav.customerDeposits,
        messages.customerDeposits.create,
      ),
      {
        ...page(
          'document',
          ClipboardTextIcon,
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
      documentPage(
        customerPayments,
        HandCoinsIcon,
        nav.customerPayments,
        messages.customerPayments.create,
      ),
      documentPage(creditNotes, FileMinusIcon, nav.creditNotes, messages.creditNotes.create),
      documentPage(
        customerRefunds,
        ArrowUUpLeftIcon,
        nav.customerRefunds,
        messages.customerRefunds.create,
      ),
      page(
        'document',
        CertificateIcon,
        nav.withholdingCertificates,
        linkOptions({ to: '/sales/withholding-certificates' }),
        'withholding_certificate.read',
      ),
      documentPage(
        openingReceivables,
        ClockCounterClockwiseIcon,
        nav.openingReceivables,
        messages.openingReceivables.create,
      ),
      page(
        'master',
        UsersThreeIcon,
        nav.customers,
        linkOptions({ to: '/sales/customers' }),
        'customer.read',
      ),
      page('master', PackageIcon, nav.items, linkOptions({ to: '/sales/items' }), 'item.read'),
    ],
  },
  {
    label: nav.purchasing,
    Icon: ShoppingCartIcon,
    pages: [
      documentPage(apBills, ReceiptIcon, nav.apBills, messages.apBills.create),
      documentPage(
        vendorDeposits,
        PiggyBankIcon,
        nav.vendorDeposits,
        messages.vendorDeposits.create,
      ),
      documentPage(
        vendorPayments,
        CreditCardIcon,
        nav.vendorPayments,
        messages.vendorPayments.create,
      ),
      page(
        'document',
        CertificateIcon,
        nav.vendorWithholdings,
        linkOptions({ to: '/purchasing/withholding-certificates' }),
        'ap_bill.read',
      ),
      documentPage(
        openingPayables,
        ClockCounterClockwiseIcon,
        nav.openingPayables,
        messages.openingPayables.create,
      ),
      page(
        'master',
        HandshakeIcon,
        nav.vendors,
        linkOptions({ to: '/purchasing/vendors' }),
        'vendor.read',
      ),
    ],
  },
  {
    label: nav.cashAndBank,
    Icon: BankIcon,
    pages: [
      documentPage(cashReceipts, HandArrowDownIcon, nav.cashReceipts, messages.cashReceipts.create),
      documentPage(
        cashDisbursements,
        HandArrowUpIcon,
        nav.cashDisbursements,
        messages.cashDisbursements.create,
      ),
      documentPage(
        cashTransfers,
        ArrowsLeftRightIcon,
        nav.cashTransfers,
        messages.cashTransfers.create,
      ),
      page(
        'document',
        ListChecksIcon,
        nav.bankReconciliations,
        linkOptions({ to: '/cash-bank/reconciliations' }),
        'bank_reconciliation.read',
      ),
      page(
        'master',
        WalletIcon,
        nav.cashAccounts,
        linkOptions({ to: '/cash-bank/accounts' }),
        'cash_account.read',
      ),
    ],
  },
  {
    label: nav.finance,
    Icon: BooksIcon,
    pages: [
      documentPage(
        manualJournals,
        NotebookIcon,
        nav.manualJournals,
        messages.manualJournals.create,
      ),
      page(
        'master',
        TreeStructureIcon,
        nav.chartOfAccounts,
        linkOptions({ to: '/finance/accounts' }),
        'account.read',
      ),
      page(
        'master',
        TargetIcon,
        nav.costCenters,
        linkOptions({ to: '/finance/cost-centers' }),
        'cost_center.read',
      ),
      page(
        'master',
        PercentIcon,
        nav.taxCodes,
        linkOptions({ to: '/finance/tax-codes' }),
        'tax_code.read',
      ),
      page(
        'master',
        CalendarCheckIcon,
        nav.paymentTerms,
        linkOptions({ to: '/sales/payment-terms' }),
        'payment_term.read',
      ),
      page(
        'master',
        CalendarDotsIcon,
        nav.fiscalYears,
        linkOptions({ to: '/finance/fiscal-years' }),
        'fiscal_period.read',
      ),
      page(
        'master',
        PathIcon,
        nav.accountMappings,
        linkOptions({ to: '/finance/account-mappings' }),
        'account_mapping.read',
      ),
    ],
  },
  {
    label: nav.reports,
    Icon: ChartBarIcon,
    pages: [
      page(
        'document',
        ChartLineUpIcon,
        nav.profitAndLoss,
        linkOptions({ to: '/finance/profit-and-loss' }),
        'financial_report.read',
      ),
      page(
        'document',
        ScalesIcon,
        nav.balanceSheet,
        linkOptions({ to: '/finance/balance-sheet' }),
        'financial_report.read',
      ),
      page(
        'document',
        ArrowsDownUpIcon,
        nav.cashFlow,
        linkOptions({ to: '/finance/cash-flow' }),
        'financial_report.read',
      ),
      page(
        'document',
        InvoiceIcon,
        nav.vatReport,
        linkOptions({ to: '/finance/vat-report' }),
        'financial_report.read',
      ),
      page(
        'document',
        CalculatorIcon,
        nav.trialBalance,
        linkOptions({ to: '/finance/trial-balance' }),
        'journal_entry.read',
      ),
      page(
        'document',
        BookOpenIcon,
        nav.generalLedger,
        linkOptions({ to: '/finance/general-ledger' }),
        'journal_entry.read',
      ),
      page(
        'document',
        ClockCountdownIcon,
        nav.receivablesAging,
        linkOptions({ to: '/sales/receivables-aging' }),
        ...receivablesAgingPermissions,
      ),
      page(
        'document',
        HourglassMediumIcon,
        nav.payablesAging,
        linkOptions({ to: '/purchasing/payables-aging' }),
        ...payablesAgingPermissions,
      ),
    ],
  },
  {
    label: nav.settings,
    Icon: GearSixIcon,
    pages: [
      page(
        'master',
        BuildingsIcon,
        nav.companySettings,
        linkOptions({ to: '/settings/company' }),
        'company_settings.read',
      ),
      page(
        'master',
        UserCircleIcon,
        nav.users,
        linkOptions({ to: '/settings/users' }),
        'user.read',
      ),
      page(
        'master',
        ShieldCheckIcon,
        nav.roles,
        linkOptions({ to: '/settings/roles' }),
        'role.read',
      ),
      page('master', HeartbeatIcon, nav.health, linkOptions({ to: '/settings/health' })),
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

/** The picture of the page a path is, or is nested under, whoever may open it. */
export function pageIcon(pathname: string): PhosphorIcon | undefined {
  return pathname === homePage.to.to ? homePage.Icon : findPage(navModules, pathname)?.page.Icon;
}

/** What the browser's tab is called for the page or document named. */
export function tabTitle(name: string | undefined): string {
  return name === undefined ? messages.appName : `${name} · ${messages.appName}`;
}
