import type { QueryClient } from '@tanstack/react-query';
import {
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  stripSearchParams,
  redirect,
} from '@tanstack/react-router';

import { AppShell } from './components/AppShell';
import { BrokenPage, UnknownPage } from './components/BrokenPage';
import { PrintSurface } from './components/PrintSurface';
import { printBatchSearchSchema } from './lib/printBatch';
import { accountSearchDefaults, accountSearchSchema } from './lib/accountSearch';
import {
  namedStatusAndTextSearchSchema,
  namedStatusSearchSchema,
  statusSearchDefaults,
  statusSearchSchema,
  statusAndTextSearchDefaults,
  statusAndTextSearchSchema,
} from './lib/recordSearch';
import { fiscalYearSearchDefaults, fiscalYearSearchSchema } from './lib/fiscalYearSearch';
import {
  cashMovementSearchDefaults,
  cashMovementSearchSchema,
  cashTransferSearchSchema,
} from './lib/cashMovementSearch';
import {
  manualJournalSearchDefaults,
  manualJournalSearchSchema,
  newManualJournalSearchSchema,
} from './lib/manualJournalSearch';
import {
  openingReceivableSearchDefaults,
  openingReceivableSearchSchema,
} from './lib/openingReceivableSearch';
import {
  openingPayableSearchDefaults,
  openingPayableSearchSchema,
} from './lib/openingPayableSearch';
import {
  customerPaymentSearchDefaults,
  customerPaymentSearchSchema,
  newCustomerPaymentSearchSchema,
} from './lib/customerPaymentSearch';
import {
  customerRefundSearchDefaults,
  customerRefundSearchSchema,
} from './lib/customerRefundSearch';
import {
  creditNoteSearchDefaults,
  creditNoteSearchSchema,
  newCreditNoteSearchSchema,
} from './lib/creditNoteSearch';
import {
  withholdingCertificateSearchDefaults,
  withholdingCertificateSearchSchema,
  unreceivedReportSearchDefaults,
  unreceivedReportSearchSchema,
} from './lib/withholdingCertificateSearch';
import { contentSelector, workScrollerSelector } from './lib/pageScroller';
import {
  apBillSearchDefaults,
  apBillSearchSchema,
  newAPBillSearchSchema,
} from './lib/apBillSearch';
import {
  vendorWithholdingSearchDefaults,
  vendorWithholdingSearchSchema,
} from './lib/vendorWithholdingSearch';
import {
  newVendorPaymentSearchSchema,
  vendorPaymentSearchDefaults,
  vendorPaymentSearchSchema,
} from './lib/vendorPaymentSearch';
import {
  newSalesInvoiceSearchSchema,
  salesInvoiceSearchDefaults,
  salesInvoiceSearchSchema,
} from './lib/salesInvoiceSearch';
import {
  invoiceHandoverSearchDefaults,
  invoiceHandoverSearchSchema,
  newHandoverSearchSchema,
} from './lib/invoiceHandover';
import { bankReconciliationSearchSchema } from './lib/bankReconciliation';
import { loginSearchSchema } from './lib/redirect';
import {
  balanceSheetSearchDefaults,
  balanceSheetSearchSchema,
  cashFlowSearchDefaults,
  cashFlowSearchSchema,
  vatSearchDefaults,
  vatSearchSchema,
  agingSearchDefaults,
  agingSearchSchema,
  generalLedgerPrintSearchDefaults,
  generalLedgerPrintSearchSchema,
  generalLedgerSearchDefaults,
  generalLedgerSearchSchema,
  profitAndLossSearchDefaults,
  profitAndLossSearchSchema,
  trialBalanceSearchDefaults,
  trialBalanceSearchSchema,
} from './lib/reportSearch';
import { newRoleSearchSchema } from './lib/roleForm';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';

export interface RouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: loginSearchSchema,
  component: LoginPage,
});

// Every route under the shell requires a Session; the shell loads /me and a 401 there
// sends the User to /login.
const shellRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'shell',
  component: AppShell,
});

const indexRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/',
  component: HomePage,
});

const healthRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings/health',
  component: lazyRouteComponent(() => import('./pages/HealthPage'), 'HealthPage'),
});

const companySettingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings/company',
  component: lazyRouteComponent(() => import('./pages/CompanySettingsPage'), 'CompanySettingsPage'),
});

const approvalSettingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings/approvals',
  component: lazyRouteComponent(
    () => import('./pages/ApprovalSettingsPage'),
    'ApprovalSettingsPage',
  ),
});

const usersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings/users',
  validateSearch: namedStatusAndTextSearchSchema,
  search: { middlewares: [stripSearchParams(statusAndTextSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/UsersPage'), 'UsersPage'),
});

const rolesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings/roles',
  component: lazyRouteComponent(() => import('./pages/RolesPage'), 'RolesPage'),
});

const newRoleRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings/roles/new',
  validateSearch: newRoleSearchSchema,
  component: lazyRouteComponent(() => import('./pages/RoleFormPage'), 'NewRolePage'),
});

const roleRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings/roles/$roleId',
  component: lazyRouteComponent(() => import('./pages/RoleFormPage'), 'EditRolePage'),
});

const chartOfAccountsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/accounts',
  validateSearch: accountSearchSchema,
  search: { middlewares: [stripSearchParams(accountSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/ChartOfAccountsPage'), 'ChartOfAccountsPage'),
});

const accountMappingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/account-mappings',
  component: lazyRouteComponent(() => import('./pages/AccountMappingsPage'), 'AccountMappingsPage'),
});

const costCentersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/cost-centers',
  validateSearch: statusSearchSchema,
  search: { middlewares: [stripSearchParams(statusSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/CostCentersPage'), 'CostCentersPage'),
});

const cashAccountsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/accounts',
  validateSearch: statusSearchSchema,
  search: { middlewares: [stripSearchParams(statusSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/CashAccountsPage'), 'CashAccountsPage'),
});

const bankReconciliationsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/reconciliations',
  validateSearch: bankReconciliationSearchSchema,
  component: lazyRouteComponent(
    () => import('./pages/BankReconciliationsPage'),
    'BankReconciliationsPage',
  ),
});

const bankReconciliationRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/reconciliations/$bankReconciliationId',
  component: lazyRouteComponent(
    () => import('./pages/BankReconciliationPage'),
    'BankReconciliationPage',
  ),
});

const customersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customers',
  validateSearch: statusAndTextSearchSchema,
  search: { middlewares: [stripSearchParams(statusAndTextSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/CustomersPage'), 'CustomersPage'),
});

const newCustomerRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customers/new',
  component: lazyRouteComponent(() => import('./pages/CustomersPage'), 'NewCustomerPage'),
});

const customerRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customers/$customerId',
  component: lazyRouteComponent(() => import('./pages/CustomersPage'), 'EditCustomerPage'),
});

const vendorsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/vendors',
  validateSearch: statusAndTextSearchSchema,
  search: { middlewares: [stripSearchParams(statusAndTextSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/VendorsPage'), 'VendorsPage'),
});

const newVendorRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/vendors/new',
  component: lazyRouteComponent(() => import('./pages/VendorsPage'), 'NewVendorPage'),
});

const vendorRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/vendors/$vendorId',
  component: lazyRouteComponent(() => import('./pages/VendorsPage'), 'EditVendorPage'),
});

const apBillsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/bills',
  validateSearch: apBillSearchSchema,
  search: { middlewares: [stripSearchParams(apBillSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/APBillsPage'), 'APBillsPage'),
});

const newAPBillRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/bills/new',
  validateSearch: newAPBillSearchSchema,
  component: lazyRouteComponent(() => import('./pages/APBillFormPage'), 'NewAPBillPage'),
});

const apBillRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/bills/$apBillId',
  component: lazyRouteComponent(() => import('./pages/APBillPage'), 'APBillPage'),
});

const editAPBillRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/bills/$apBillId/edit',
  component: lazyRouteComponent(() => import('./pages/APBillFormPage'), 'EditAPBillPage'),
});

const vendorDepositsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/deposits',
  validateSearch: apBillSearchSchema,
  search: { middlewares: [stripSearchParams(apBillSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/VendorDepositsPage'), 'VendorDepositsPage'),
});

const newVendorDepositRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/deposits/new',
  component: lazyRouteComponent(
    () => import('./pages/VendorDepositFormPage'),
    'NewVendorDepositPage',
  ),
});

const vendorDepositRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/deposits/$vendorDepositId',
  component: lazyRouteComponent(() => import('./pages/VendorDepositPage'), 'VendorDepositPage'),
});

const editVendorDepositRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/deposits/$vendorDepositId/edit',
  component: lazyRouteComponent(
    () => import('./pages/VendorDepositFormPage'),
    'EditVendorDepositPage',
  ),
});

const vendorWithholdingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/withholding-certificates',
  validateSearch: vendorWithholdingSearchSchema,
  search: { middlewares: [stripSearchParams(vendorWithholdingSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/VendorWithholdingsPage'),
    'VendorWithholdingsPage',
  ),
});

const vendorPaymentsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/payments',
  validateSearch: vendorPaymentSearchSchema,
  search: { middlewares: [stripSearchParams(vendorPaymentSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/VendorPaymentsPage'), 'VendorPaymentsPage'),
});

const newVendorPaymentRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/payments/new',
  validateSearch: newVendorPaymentSearchSchema,
  component: lazyRouteComponent(
    () => import('./pages/VendorPaymentFormPage'),
    'NewVendorPaymentPage',
  ),
});

const vendorPaymentRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/payments/$vendorPaymentId',
  component: lazyRouteComponent(() => import('./pages/VendorPaymentPage'), 'VendorPaymentPage'),
});

const editVendorPaymentRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/payments/$vendorPaymentId/edit',
  component: lazyRouteComponent(
    () => import('./pages/VendorPaymentFormPage'),
    'EditVendorPaymentPage',
  ),
});

const paymentTermsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/payment-terms',
  validateSearch: namedStatusSearchSchema,
  search: { middlewares: [stripSearchParams(statusSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/PaymentTermsPage'), 'PaymentTermsPage'),
});

const itemsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/items',
  validateSearch: statusAndTextSearchSchema,
  search: { middlewares: [stripSearchParams(statusAndTextSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/ItemsPage'), 'ItemsPage'),
});

const invoiceHandoversRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/invoice-handovers',
  validateSearch: invoiceHandoverSearchSchema,
  search: { middlewares: [stripSearchParams(invoiceHandoverSearchDefaults)] },
  beforeLoad: ({ search: { number, ...search } }) => {
    if (number !== undefined) {
      redirect({
        to: '/sales/invoice-handovers',
        search: { ...search, search: search.search || number },
        replace: true,
        throw: true,
      });
    }
  },
  component: lazyRouteComponent(
    () => import('./pages/InvoiceHandoversPage'),
    'InvoiceHandoversPage',
  ),
});

const newInvoiceHandoverRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/invoice-handovers/new',
  validateSearch: newHandoverSearchSchema,
  component: lazyRouteComponent(
    () => import('./pages/InvoiceHandoverFormPage'),
    'NewInvoiceHandoverPage',
  ),
});

const invoiceHandoverRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/invoice-handovers/$invoiceHandoverId',
  component: lazyRouteComponent(() => import('./pages/InvoiceHandoverPage'), 'InvoiceHandoverPage'),
});

const salesInvoicesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/invoices',
  validateSearch: salesInvoiceSearchSchema,
  search: { middlewares: [stripSearchParams(salesInvoiceSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/SalesInvoicesPage'), 'SalesInvoicesPage'),
});

const newSalesInvoiceRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/invoices/new',
  validateSearch: newSalesInvoiceSearchSchema,
  component: lazyRouteComponent(
    () => import('./pages/SalesInvoiceFormPage'),
    'NewSalesInvoicePage',
  ),
});

const salesInvoiceRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/invoices/$salesInvoiceId',
  component: lazyRouteComponent(() => import('./pages/SalesInvoicePage'), 'SalesInvoicePage'),
});

const editSalesInvoiceRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/invoices/$salesInvoiceId/edit',
  component: lazyRouteComponent(
    () => import('./pages/SalesInvoiceFormPage'),
    'EditSalesInvoicePage',
  ),
});

const customerDepositsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/deposits',
  validateSearch: salesInvoiceSearchSchema,
  search: { middlewares: [stripSearchParams(salesInvoiceSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/CustomerDepositsPage'),
    'CustomerDepositsPage',
  ),
});

const newCustomerDepositRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/deposits/new',
  component: lazyRouteComponent(
    () => import('./pages/CustomerDepositFormPage'),
    'NewCustomerDepositPage',
  ),
});

const customerDepositRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/deposits/$customerDepositId',
  component: lazyRouteComponent(() => import('./pages/CustomerDepositPage'), 'CustomerDepositPage'),
});

const editCustomerDepositRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/deposits/$customerDepositId/edit',
  component: lazyRouteComponent(
    () => import('./pages/CustomerDepositFormPage'),
    'EditCustomerDepositPage',
  ),
});

const openingReceivablesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/opening-receivables',
  validateSearch: openingReceivableSearchSchema,
  search: { middlewares: [stripSearchParams(openingReceivableSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/OpeningReceivablesPage'),
    'OpeningReceivablesPage',
  ),
});

const newOpeningReceivableRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/opening-receivables/new',
  component: lazyRouteComponent(
    () => import('./pages/OpeningReceivableFormPage'),
    'NewOpeningReceivablePage',
  ),
});

const openingReceivableRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/opening-receivables/$openingReceivableId',
  component: lazyRouteComponent(
    () => import('./pages/OpeningReceivablePage'),
    'OpeningReceivablePage',
  ),
});

const editOpeningReceivableRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/opening-receivables/$openingReceivableId/edit',
  component: lazyRouteComponent(
    () => import('./pages/OpeningReceivableFormPage'),
    'EditOpeningReceivablePage',
  ),
});

const openingPayablesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/opening-payables',
  validateSearch: openingPayableSearchSchema,
  search: { middlewares: [stripSearchParams(openingPayableSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/OpeningPayablesPage'), 'OpeningPayablesPage'),
});

const newOpeningPayableRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/opening-payables/new',
  component: lazyRouteComponent(
    () => import('./pages/OpeningPayableFormPage'),
    'NewOpeningPayablePage',
  ),
});

const openingPayableRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/opening-payables/$openingPayableId',
  component: lazyRouteComponent(() => import('./pages/OpeningPayablePage'), 'OpeningPayablePage'),
});

const editOpeningPayableRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/opening-payables/$openingPayableId/edit',
  component: lazyRouteComponent(
    () => import('./pages/OpeningPayableFormPage'),
    'EditOpeningPayablePage',
  ),
});

const customerPaymentsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-payments',
  validateSearch: customerPaymentSearchSchema,
  search: { middlewares: [stripSearchParams(customerPaymentSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/CustomerPaymentsPage'),
    'CustomerPaymentsPage',
  ),
});

const newCustomerPaymentRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-payments/new',
  validateSearch: newCustomerPaymentSearchSchema,
  component: lazyRouteComponent(
    () => import('./pages/CustomerPaymentFormPage'),
    'NewCustomerPaymentPage',
  ),
});

const customerPaymentRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-payments/$customerPaymentId',
  component: lazyRouteComponent(() => import('./pages/CustomerPaymentPage'), 'CustomerPaymentPage'),
});

const editCustomerPaymentRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-payments/$customerPaymentId/edit',
  component: lazyRouteComponent(
    () => import('./pages/CustomerPaymentFormPage'),
    'EditCustomerPaymentPage',
  ),
});

const customerRefundsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-refunds',
  validateSearch: customerRefundSearchSchema,
  search: { middlewares: [stripSearchParams(customerRefundSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/CustomerRefundsPage'), 'CustomerRefundsPage'),
});

const newCustomerRefundRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-refunds/new',
  component: lazyRouteComponent(
    () => import('./pages/CustomerRefundFormPage'),
    'NewCustomerRefundPage',
  ),
});

const customerRefundRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-refunds/$customerRefundId',
  component: lazyRouteComponent(() => import('./pages/CustomerRefundPage'), 'CustomerRefundPage'),
});

const editCustomerRefundRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-refunds/$customerRefundId/edit',
  component: lazyRouteComponent(
    () => import('./pages/CustomerRefundFormPage'),
    'EditCustomerRefundPage',
  ),
});

const creditNotesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/credit-notes',
  validateSearch: creditNoteSearchSchema,
  search: { middlewares: [stripSearchParams(creditNoteSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/CreditNotesPage'), 'CreditNotesPage'),
});

const newCreditNoteRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/credit-notes/new',
  validateSearch: newCreditNoteSearchSchema,
  component: lazyRouteComponent(() => import('./pages/CreditNoteFormPage'), 'NewCreditNotePage'),
});

const creditNoteRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/credit-notes/$creditNoteId',
  component: lazyRouteComponent(() => import('./pages/CreditNotePage'), 'CreditNotePage'),
});

const editCreditNoteRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/credit-notes/$creditNoteId/edit',
  component: lazyRouteComponent(() => import('./pages/CreditNoteFormPage'), 'EditCreditNotePage'),
});

const withholdingCertificatesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/withholding-certificates',
  validateSearch: withholdingCertificateSearchSchema,
  search: { middlewares: [stripSearchParams(withholdingCertificateSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/WithholdingCertificatesPage'),
    'WithholdingCertificatesPage',
  ),
});

const cashDisbursementsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/disbursements',
  validateSearch: cashMovementSearchSchema,
  search: { middlewares: [stripSearchParams(cashMovementSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/CashDisbursementsPage'),
    'CashDisbursementsPage',
  ),
});

const newCashDisbursementRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/disbursements/new',
  component: lazyRouteComponent(
    () => import('./pages/CashDisbursementFormPage'),
    'NewCashDisbursementPage',
  ),
});

const cashDisbursementRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/disbursements/$cashDisbursementId',
  component: lazyRouteComponent(
    () => import('./pages/CashDisbursementPage'),
    'CashDisbursementPage',
  ),
});

const editCashDisbursementRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/disbursements/$cashDisbursementId/edit',
  component: lazyRouteComponent(
    () => import('./pages/CashDisbursementFormPage'),
    'EditCashDisbursementPage',
  ),
});

const cashReceiptsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/receipts',
  validateSearch: cashMovementSearchSchema,
  search: { middlewares: [stripSearchParams(cashMovementSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/CashReceiptsPage'), 'CashReceiptsPage'),
});

const newCashReceiptRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/receipts/new',
  component: lazyRouteComponent(() => import('./pages/CashReceiptFormPage'), 'NewCashReceiptPage'),
});

const cashReceiptRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/receipts/$cashReceiptId',
  component: lazyRouteComponent(() => import('./pages/CashReceiptPage'), 'CashReceiptPage'),
});

const editCashReceiptRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/receipts/$cashReceiptId/edit',
  component: lazyRouteComponent(() => import('./pages/CashReceiptFormPage'), 'EditCashReceiptPage'),
});

const cashTransfersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/transfers',
  validateSearch: cashTransferSearchSchema,
  search: { middlewares: [stripSearchParams(cashMovementSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/CashTransfersPage'), 'CashTransfersPage'),
});

const newCashTransferRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/transfers/new',
  component: lazyRouteComponent(
    () => import('./pages/CashTransferFormPage'),
    'NewCashTransferPage',
  ),
});

const cashTransferRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/transfers/$cashTransferId',
  component: lazyRouteComponent(() => import('./pages/CashTransferPage'), 'CashTransferPage'),
});

const editCashTransferRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/transfers/$cashTransferId/edit',
  component: lazyRouteComponent(
    () => import('./pages/CashTransferFormPage'),
    'EditCashTransferPage',
  ),
});

const taxCodesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/tax-codes',
  validateSearch: statusSearchSchema,
  search: { middlewares: [stripSearchParams(statusSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/TaxCodesPage'), 'TaxCodesPage'),
});

const fiscalYearsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/fiscal-years',
  validateSearch: fiscalYearSearchSchema,
  search: { middlewares: [stripSearchParams(fiscalYearSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/FiscalYearsPage'), 'FiscalYearsPage'),
});

const manualJournalsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/manual-journals',
  validateSearch: manualJournalSearchSchema,
  search: { middlewares: [stripSearchParams(manualJournalSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/ManualJournalsPage'), 'ManualJournalsPage'),
});

const newManualJournalRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/manual-journals/new',
  validateSearch: newManualJournalSearchSchema,
  component: lazyRouteComponent(
    () => import('./pages/ManualJournalFormPage'),
    'NewManualJournalPage',
  ),
});

const manualJournalRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/manual-journals/$manualJournalId',
  component: lazyRouteComponent(() => import('./pages/ManualJournalPage'), 'ManualJournalPage'),
});

const editManualJournalRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/manual-journals/$manualJournalId/edit',
  component: lazyRouteComponent(
    () => import('./pages/ManualJournalFormPage'),
    'EditManualJournalPage',
  ),
});

const generalLedgerRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/general-ledger',
  validateSearch: generalLedgerSearchSchema,
  search: { middlewares: [stripSearchParams(generalLedgerSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/GeneralLedgerPage'), 'GeneralLedgerPage'),
});

const balanceSheetRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/balance-sheet',
  validateSearch: balanceSheetSearchSchema,
  search: { middlewares: [stripSearchParams(balanceSheetSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/BalanceSheetPage'), 'BalanceSheetPage'),
});

const receivablesAgingRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/receivables-aging',
  validateSearch: agingSearchSchema,
  search: { middlewares: [stripSearchParams(agingSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/ReceivablesAgingPage'),
    'ReceivablesAgingPage',
  ),
});

const payablesAgingRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/payables-aging',
  validateSearch: agingSearchSchema,
  search: { middlewares: [stripSearchParams(agingSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/PayablesAgingPage'), 'PayablesAgingPage'),
});

const profitAndLossRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/profit-and-loss',
  validateSearch: profitAndLossSearchSchema,
  search: { middlewares: [stripSearchParams(profitAndLossSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/ProfitAndLossPage'), 'ProfitAndLossPage'),
});

const cashFlowRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/cash-flow',
  validateSearch: cashFlowSearchSchema,
  search: { middlewares: [stripSearchParams(cashFlowSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/CashFlowPage'), 'CashFlowPage'),
});

const vatReportRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/vat-report',
  validateSearch: vatSearchSchema,
  search: { middlewares: [stripSearchParams(vatSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/VATReportPage'), 'VATReportPage'),
});

const trialBalanceRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/trial-balance',
  validateSearch: trialBalanceSearchSchema,
  search: { middlewares: [stripSearchParams(trialBalanceSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/TrialBalancePage'), 'TrialBalancePage'),
});

// An address that names no page: under the shell, so the menu stays beside it (#667).
const unknownRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '$',
  component: UnknownPage,
});

// A printed report stands alone, without the shell: its own page laid out for the print
// dialog. A 401 still sends the User to /login.
const printRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/print',
  component: PrintSurface,
});

const trialBalancePrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/finance/trial-balance',
  validateSearch: trialBalanceSearchSchema,
  search: { middlewares: [stripSearchParams(trialBalanceSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/TrialBalancePrintPage'),
    'TrialBalancePrintPage',
  ),
});

const generalLedgerPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/finance/general-ledger',
  validateSearch: generalLedgerPrintSearchSchema,
  search: { middlewares: [stripSearchParams(generalLedgerPrintSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/GeneralLedgerPrintPage'),
    'GeneralLedgerPrintPage',
  ),
});

const profitAndLossPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/finance/profit-and-loss',
  validateSearch: profitAndLossSearchSchema,
  search: { middlewares: [stripSearchParams(profitAndLossSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/ProfitAndLossPrintPage'),
    'ProfitAndLossPrintPage',
  ),
});

const cashFlowPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/finance/cash-flow',
  validateSearch: cashFlowSearchSchema,
  search: { middlewares: [stripSearchParams(cashFlowSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/CashFlowPrintPage'), 'CashFlowPrintPage'),
});

const vatReportPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/finance/vat-report',
  validateSearch: vatSearchSchema,
  search: { middlewares: [stripSearchParams(vatSearchDefaults)] },
  component: lazyRouteComponent(() => import('./pages/VATReportPrintPage'), 'VATReportPrintPage'),
});

const balanceSheetPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/finance/balance-sheet',
  validateSearch: balanceSheetSearchSchema,
  search: { middlewares: [stripSearchParams(balanceSheetSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/BalanceSheetPrintPage'),
    'BalanceSheetPrintPage',
  ),
});

const receivablesAgingPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/receivables-aging',
  validateSearch: agingSearchSchema,
  search: { middlewares: [stripSearchParams(agingSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/ReceivablesAgingPrintPage'),
    'ReceivablesAgingPrintPage',
  ),
});

const payablesAgingPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/purchasing/payables-aging',
  validateSearch: agingSearchSchema,
  search: { middlewares: [stripSearchParams(agingSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/PayablesAgingPrintPage'),
    'PayablesAgingPrintPage',
  ),
});

const unreceivedWithholdingCertificatesPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/unreceived-withholding-certificates',
  validateSearch: unreceivedReportSearchSchema,
  search: { middlewares: [stripSearchParams(unreceivedReportSearchDefaults)] },
  component: lazyRouteComponent(
    () => import('./pages/UnreceivedWithholdingCertificatesPrintPage'),
    'UnreceivedWithholdingCertificatesPrintPage',
  ),
});

const invoiceHandoverPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/invoice-handovers/$invoiceHandoverId',
  component: lazyRouteComponent(
    () => import('./pages/InvoiceHandoverPrintPage'),
    'InvoiceHandoverPrintPage',
  ),
});

const salesInvoicePrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/invoices/$salesInvoiceId',
  component: lazyRouteComponent(
    () => import('./pages/SalesInvoicePrintPage'),
    'SalesInvoicePrintPage',
  ),
});

const salesInvoiceReceiptRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/invoices/$salesInvoiceId/receipt',
  component: lazyRouteComponent(
    () => import('./pages/OfficialReceiptPrintPage'),
    'SalesInvoiceReceiptPage',
  ),
});

const customerDepositPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/deposits/$customerDepositId',
  component: lazyRouteComponent(
    () => import('./pages/CustomerDepositPrintPage'),
    'CustomerDepositPrintPage',
  ),
});

const customerDepositReceiptRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/deposits/$customerDepositId/receipt',
  component: lazyRouteComponent(
    () => import('./pages/OfficialReceiptPrintPage'),
    'CustomerDepositReceiptPage',
  ),
});

const customerPaymentReceiptRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/customer-payments/$customerPaymentId/receipt',
  component: lazyRouteComponent(
    () => import('./pages/OfficialReceiptPrintPage'),
    'CustomerPaymentReceiptPage',
  ),
});

const customerPaymentPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/customer-payments/$customerPaymentId',
  component: lazyRouteComponent(
    () => import('./pages/CustomerPaymentPrintPage'),
    'CustomerPaymentPrintPage',
  ),
});

const vendorPaymentPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/purchasing/payments/$vendorPaymentId',
  component: lazyRouteComponent(
    () => import('./pages/VendorPaymentPrintPage'),
    'VendorPaymentPrintPage',
  ),
});

const creditNotePrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/credit-notes/$creditNoteId',
  component: lazyRouteComponent(() => import('./pages/CreditNotePrintPage'), 'CreditNotePrintPage'),
});

const cashDisbursementPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/cash-bank/disbursements/$cashDisbursementId',
  component: lazyRouteComponent(
    () => import('./pages/CashDisbursementPrintPage'),
    'CashDisbursementPrintPage',
  ),
});

const cashReceiptPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/cash-bank/receipts/$cashReceiptId',
  component: lazyRouteComponent(
    () => import('./pages/CashReceiptPrintPage'),
    'CashReceiptPrintPage',
  ),
});

const documentBatchPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/documents',
  validateSearch: printBatchSearchSchema,
  component: lazyRouteComponent(
    () => import('./pages/DocumentBatchPrintPage'),
    'DocumentBatchPrintPage',
  ),
});

const bankReconciliationPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/cash-bank/reconciliations/$bankReconciliationId',
  component: lazyRouteComponent(
    () => import('./pages/BankReconciliationPrintPage'),
    'BankReconciliationPrintPage',
  ),
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  printRoute.addChildren([
    trialBalancePrintRoute,
    generalLedgerPrintRoute,
    profitAndLossPrintRoute,
    balanceSheetPrintRoute,
    cashFlowPrintRoute,
    vatReportPrintRoute,
    receivablesAgingPrintRoute,
    payablesAgingPrintRoute,
    unreceivedWithholdingCertificatesPrintRoute,
    salesInvoicePrintRoute,
    invoiceHandoverPrintRoute,
    customerPaymentPrintRoute,
    salesInvoiceReceiptRoute,
    customerDepositPrintRoute,
    customerDepositReceiptRoute,
    customerPaymentReceiptRoute,
    vendorPaymentPrintRoute,
    creditNotePrintRoute,
    cashDisbursementPrintRoute,
    cashReceiptPrintRoute,
    bankReconciliationPrintRoute,
    documentBatchPrintRoute,
  ]),
  shellRoute.addChildren([
    indexRoute,
    companySettingsRoute,
    approvalSettingsRoute,
    usersRoute,
    rolesRoute,
    newRoleRoute,
    roleRoute,
    healthRoute,
    chartOfAccountsRoute,
    costCentersRoute,
    taxCodesRoute,
    customersRoute,
    newCustomerRoute,
    customerRoute,
    vendorsRoute,
    newVendorRoute,
    vendorRoute,
    apBillsRoute,
    newAPBillRoute,
    apBillRoute,
    editAPBillRoute,
    vendorDepositsRoute,
    newVendorDepositRoute,
    vendorDepositRoute,
    editVendorDepositRoute,
    vendorWithholdingsRoute,
    vendorPaymentsRoute,
    newVendorPaymentRoute,
    vendorPaymentRoute,
    editVendorPaymentRoute,
    paymentTermsRoute,
    itemsRoute,
    cashAccountsRoute,
    bankReconciliationsRoute,
    bankReconciliationRoute,
    salesInvoicesRoute,
    newSalesInvoiceRoute,
    salesInvoiceRoute,
    editSalesInvoiceRoute,
    customerDepositsRoute,
    newCustomerDepositRoute,
    customerDepositRoute,
    editCustomerDepositRoute,
    invoiceHandoversRoute,
    newInvoiceHandoverRoute,
    invoiceHandoverRoute,
    openingReceivablesRoute,
    newOpeningReceivableRoute,
    openingReceivableRoute,
    editOpeningReceivableRoute,
    openingPayablesRoute,
    newOpeningPayableRoute,
    openingPayableRoute,
    editOpeningPayableRoute,
    customerPaymentsRoute,
    newCustomerPaymentRoute,
    customerPaymentRoute,
    editCustomerPaymentRoute,
    customerRefundsRoute,
    newCustomerRefundRoute,
    customerRefundRoute,
    editCustomerRefundRoute,
    creditNotesRoute,
    newCreditNoteRoute,
    creditNoteRoute,
    editCreditNoteRoute,
    withholdingCertificatesRoute,
    cashDisbursementsRoute,
    newCashDisbursementRoute,
    cashDisbursementRoute,
    editCashDisbursementRoute,
    cashReceiptsRoute,
    newCashReceiptRoute,
    cashReceiptRoute,
    editCashReceiptRoute,
    cashTransfersRoute,
    newCashTransferRoute,
    cashTransferRoute,
    editCashTransferRoute,
    fiscalYearsRoute,
    manualJournalsRoute,
    newManualJournalRoute,
    manualJournalRoute,
    editManualJournalRoute,
    generalLedgerRoute,
    trialBalanceRoute,
    accountMappingsRoute,
    profitAndLossRoute,
    balanceSheetRoute,
    cashFlowRoute,
    vatReportRoute,
    receivablesAgingRoute,
    payablesAgingRoute,
    unknownRoute,
  ]),
]);

export type AppRouter = ReturnType<typeof createAppRouter>;

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    context: { queryClient },
    defaultPreloadStaleTime: 0,
    defaultErrorComponent: BrokenPage,
    defaultNotFoundComponent: UnknownPage,
    // Beside the rail the page scrolls in its own box, which the browser does not bring back itself:
    // a new page starts at its top, and Back returns to where it was.
    scrollRestoration: true,
    scrollToTopSelectors: [contentSelector, workScrollerSelector],
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
}
