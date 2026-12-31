// The one catalogue of where a User can go. The menu, the mark on the page open now, the
// breadcrumb, and the tab title all read it, so a page is listed once.
import type { Icon as PhosphorIcon } from '@phosphor-icons/react';
import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { ArrowsLeftRightIcon } from '@phosphor-icons/react/dist/csr/ArrowsLeftRight';
import { BankIcon } from '@phosphor-icons/react/dist/csr/Bank';
import { BookOpenIcon } from '@phosphor-icons/react/dist/csr/BookOpen';
import { BooksIcon } from '@phosphor-icons/react/dist/csr/Books';
import { BuildingsIcon } from '@phosphor-icons/react/dist/csr/Buildings';
import { CalendarBlankIcon } from '@phosphor-icons/react/dist/csr/CalendarBlank';
import { CalendarCheckIcon } from '@phosphor-icons/react/dist/csr/CalendarCheck';
import { CertificateIcon } from '@phosphor-icons/react/dist/csr/Certificate';
import { ChartBarIcon } from '@phosphor-icons/react/dist/csr/ChartBar';
import { ChartLineUpIcon } from '@phosphor-icons/react/dist/csr/ChartLineUp';
import { CheckSquareIcon } from '@phosphor-icons/react/dist/csr/CheckSquare';
import { ClockCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ClockCounterClockwise';
import { EnvelopeOpenIcon } from '@phosphor-icons/react/dist/csr/EnvelopeOpen';
import { FileMinusIcon } from '@phosphor-icons/react/dist/csr/FileMinus';
import { FileTextIcon } from '@phosphor-icons/react/dist/csr/FileText';
import { GearSixIcon } from '@phosphor-icons/react/dist/csr/GearSix';
import { HandArrowDownIcon } from '@phosphor-icons/react/dist/csr/HandArrowDown';
import { HandArrowUpIcon } from '@phosphor-icons/react/dist/csr/HandArrowUp';
import { HandCoinsIcon } from '@phosphor-icons/react/dist/csr/HandCoins';
import { HeartbeatIcon } from '@phosphor-icons/react/dist/csr/Heartbeat';
import { HourglassLowIcon } from '@phosphor-icons/react/dist/csr/HourglassLow';
import { HourglassMediumIcon } from '@phosphor-icons/react/dist/csr/HourglassMedium';
import { HouseIcon } from '@phosphor-icons/react/dist/csr/House';
import { LinkIcon } from '@phosphor-icons/react/dist/csr/Link';
import { ListNumbersIcon } from '@phosphor-icons/react/dist/csr/ListNumbers';
import { MapPinIcon } from '@phosphor-icons/react/dist/csr/MapPin';
import { MoneyIcon } from '@phosphor-icons/react/dist/csr/Money';
import { NotebookIcon } from '@phosphor-icons/react/dist/csr/Notebook';
import { PackageIcon } from '@phosphor-icons/react/dist/csr/Package';
import { PercentIcon } from '@phosphor-icons/react/dist/csr/Percent';
import { PiggyBankIcon } from '@phosphor-icons/react/dist/csr/PiggyBank';
import { ReceiptIcon } from '@phosphor-icons/react/dist/csr/Receipt';
import { ScalesIcon } from '@phosphor-icons/react/dist/csr/Scales';
import { SealCheckIcon } from '@phosphor-icons/react/dist/csr/SealCheck';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/csr/ShieldCheck';
import { ShoppingCartIcon } from '@phosphor-icons/react/dist/csr/ShoppingCart';
import { StorefrontIcon } from '@phosphor-icons/react/dist/csr/Storefront';
import { TreeStructureIcon } from '@phosphor-icons/react/dist/csr/TreeStructure';
import { UserIcon } from '@phosphor-icons/react/dist/csr/User';
import { UsersThreeIcon } from '@phosphor-icons/react/dist/csr/UsersThree';
import { WavesIcon } from '@phosphor-icons/react/dist/csr/Waves';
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

/** The heading a page stands under in the panel of its module. */
export type NavGroup = 'documents' | 'masters' | 'statements' | 'balances' | 'company';

export interface NavPage {
  label: string;
  /** Stands beside its name in the menu. */
  Icon: PhosphorIcon;
  to: Destination;
  /** Any one of them opens the page; a page with none is open to every signed-in User. */
  permissions: readonly Permission[];
  group: NavGroup;
  /** The way to a new document of this page, with what it takes to make one. */
  create?: { label: string; to: Destination; permission: Permission };
}

export interface NavModule {
  label: string;
  Icon: PhosphorIcon;
  /** Stands at the foot of the rail, away from the modules of daily work. */
  atFoot?: true;
  pages: readonly NavPage[];
  /** Reports of another module its people read; they never make the module show by themselves. */
  related: readonly NavPage[];
}

const nav = messages.nav;

export const homePage = {
  label: nav.home,
  Icon: HouseIcon,
  to: linkOptions({ to: '/' }),
} as const;

function page(
  group: NavGroup,
  Icon: PhosphorIcon,
  label: string,
  to: Destination,
  ...permissions: readonly Permission[]
): NavPage {
  return { group, Icon, label, to, permissions };
}

/** The page of a Source Document, whose routes and Permissions its adapter already holds. */
function documentPage(
  document: SourceDocumentAdapter<unknown>,
  Icon: PhosphorIcon,
  label: string,
  createLabel: string,
): NavPage {
  return {
    ...page('documents', Icon, label, document.routes.list, documentPermission(document, 'read')),
    create: {
      label: createLabel,
      to: document.routes.create,
      permission: documentPermission(document, 'create'),
    },
  };
}

// The reports more than one module leads to.
const cashFlow = page(
  'statements',
  WavesIcon,
  nav.cashFlow,
  linkOptions({ to: '/finance/cash-flow' }),
  'financial_report.read',
);
const generalLedger = page(
  'statements',
  BookOpenIcon,
  nav.generalLedger,
  linkOptions({ to: '/finance/general-ledger' }),
  'journal_entry.read',
);
const trialBalance = page(
  'statements',
  ListNumbersIcon,
  nav.trialBalance,
  linkOptions({ to: '/finance/trial-balance' }),
  'journal_entry.read',
);
const receivablesAging = page(
  'balances',
  HourglassMediumIcon,
  nav.receivablesAging,
  linkOptions({ to: '/sales/receivables-aging' }),
  ...receivablesAgingPermissions,
);
const payablesAging = page(
  'balances',
  HourglassLowIcon,
  nav.payablesAging,
  linkOptions({ to: '/purchasing/payables-aging' }),
  ...payablesAgingPermissions,
);
const vatReport = page(
  'balances',
  PercentIcon,
  nav.vatReport,
  linkOptions({ to: '/finance/vat-report' }),
  'financial_report.read',
);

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
          'documents',
          EnvelopeOpenIcon,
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
        'documents',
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
        'masters',
        UsersThreeIcon,
        nav.customers,
        linkOptions({ to: '/sales/customers' }),
        'customer.read',
      ),
      page('masters', PackageIcon, nav.items, linkOptions({ to: '/sales/items' }), 'item.read'),
    ],
    related: [receivablesAging, vatReport],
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
        HandArrowUpIcon,
        nav.vendorPayments,
        messages.vendorPayments.create,
      ),
      page(
        'documents',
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
        'masters',
        BuildingsIcon,
        nav.vendors,
        linkOptions({ to: '/purchasing/vendors' }),
        'vendor.read',
      ),
    ],
    related: [payablesAging, vatReport],
  },
  {
    label: nav.cashAndBank,
    Icon: BankIcon,
    pages: [
      documentPage(cashReceipts, HandArrowDownIcon, nav.cashReceipts, messages.cashReceipts.create),
      documentPage(
        cashDisbursements,
        MoneyIcon,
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
        'documents',
        CheckSquareIcon,
        nav.bankReconciliations,
        linkOptions({ to: '/cash-bank/reconciliations' }),
        'bank_reconciliation.read',
      ),
      page(
        'masters',
        BankIcon,
        nav.cashAccounts,
        linkOptions({ to: '/cash-bank/accounts' }),
        'cash_account.read',
      ),
    ],
    related: [cashFlow],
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
        'masters',
        TreeStructureIcon,
        nav.chartOfAccounts,
        linkOptions({ to: '/finance/accounts' }),
        'account.read',
      ),
      page(
        'masters',
        MapPinIcon,
        nav.costCenters,
        linkOptions({ to: '/finance/cost-centers' }),
        'cost_center.read',
      ),
      page(
        'masters',
        PercentIcon,
        nav.taxCodes,
        linkOptions({ to: '/finance/tax-codes' }),
        'tax_code.read',
      ),
      page(
        'masters',
        CalendarCheckIcon,
        nav.paymentTerms,
        linkOptions({ to: '/sales/payment-terms' }),
        'payment_term.read',
      ),
      page(
        'masters',
        CalendarBlankIcon,
        nav.fiscalYears,
        linkOptions({ to: '/finance/fiscal-years' }),
        'fiscal_period.read',
      ),
      page(
        'masters',
        LinkIcon,
        nav.accountMappings,
        linkOptions({ to: '/finance/account-mappings' }),
        'account_mapping.read',
      ),
    ],
    related: [generalLedger, trialBalance],
  },
  {
    label: nav.reports,
    Icon: ChartBarIcon,
    pages: [
      page(
        'statements',
        ChartLineUpIcon,
        nav.profitAndLoss,
        linkOptions({ to: '/finance/profit-and-loss' }),
        'financial_report.read',
      ),
      page(
        'statements',
        ScalesIcon,
        nav.balanceSheet,
        linkOptions({ to: '/finance/balance-sheet' }),
        'financial_report.read',
      ),
      cashFlow,
      generalLedger,
      trialBalance,
      receivablesAging,
      payablesAging,
      vatReport,
    ],
    related: [],
  },
  {
    label: nav.settings,
    Icon: GearSixIcon,
    atFoot: true,
    pages: [
      page(
        'company',
        GearSixIcon,
        nav.companySettings,
        linkOptions({ to: '/settings/company' }),
        'company_settings.read',
      ),
      page('company', UserIcon, nav.users, linkOptions({ to: '/settings/users' }), 'user.read'),
      page(
        'company',
        ShieldCheckIcon,
        nav.roles,
        linkOptions({ to: '/settings/roles' }),
        'role.read',
      ),
      page(
        'company',
        SealCheckIcon,
        nav.approvalSettings,
        linkOptions({ to: '/settings/approvals' }),
        'approval_settings.read',
      ),
      page('company', HeartbeatIcon, nav.health, linkOptions({ to: '/settings/health' })),
    ],
    related: [],
  },
];

/** The catalogue me may see: no page me cannot open, no create me may not do, no empty module. */
export function modulesFor(me: Me): NavModule[] {
  const opens = ({ permissions }: NavPage) => permissions.length === 0 || canAny(me, permissions);
  return navModules.flatMap((module) => {
    const pages = module.pages
      .filter(opens)
      .map(({ create, ...entry }) =>
        create !== undefined && can(me, create.permission) ? { ...entry, create } : entry,
      );
    return pages.length === 0 ? [] : [{ ...module, pages, related: module.related.filter(opens) }];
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
