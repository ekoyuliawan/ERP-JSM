import type { QueryClient } from '@tanstack/react-query';
import {
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  stripSearchParams,
  redirect,
} from '@tanstack/react-router';

import { AppShell } from './components/AppShell';
import { BrokenPage, UnknownPage } from './components/BrokenPage';
import { PrintSurface } from './components/PrintSurface';
import { printBatchSearchSchema } from './lib/printBatch';
import { accountSearchDefaults, accountSearchSchema } from './lib/accountSearch';
import {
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
import { AccountMappingsPage } from './pages/AccountMappingsPage';
import { BalanceSheetPage } from './pages/BalanceSheetPage';
import { BalanceSheetPrintPage } from './pages/BalanceSheetPrintPage';
import { CashFlowPage } from './pages/CashFlowPage';
import { CashFlowPrintPage } from './pages/CashFlowPrintPage';
import { VATReportPage } from './pages/VATReportPage';
import { VATReportPrintPage } from './pages/VATReportPrintPage';
import { PayablesAgingPage } from './pages/PayablesAgingPage';
import { PayablesAgingPrintPage } from './pages/PayablesAgingPrintPage';
import { ReceivablesAgingPage } from './pages/ReceivablesAgingPage';
import { ReceivablesAgingPrintPage } from './pages/ReceivablesAgingPrintPage';
import { BankReconciliationPage } from './pages/BankReconciliationPage';
import { BankReconciliationPrintPage } from './pages/BankReconciliationPrintPage';
import { BankReconciliationsPage } from './pages/BankReconciliationsPage';
import { CashAccountsPage } from './pages/CashAccountsPage';
import { ChartOfAccountsPage } from './pages/ChartOfAccountsPage';
import { CompanySettingsPage } from './pages/CompanySettingsPage';
import { CostCentersPage } from './pages/CostCentersPage';
import { CustomersPage, EditCustomerPage, NewCustomerPage } from './pages/CustomersPage';
import { EditVendorPage, NewVendorPage, VendorsPage } from './pages/VendorsPage';
import { APBillsPage } from './pages/APBillsPage';
import { EditAPBillPage, NewAPBillPage } from './pages/APBillFormPage';
import { APBillPage } from './pages/APBillPage';
import { VendorDepositsPage } from './pages/VendorDepositsPage';
import { EditVendorDepositPage, NewVendorDepositPage } from './pages/VendorDepositFormPage';
import { VendorDepositPage } from './pages/VendorDepositPage';
import { VendorWithholdingsPage } from './pages/VendorWithholdingsPage';
import { EditVendorPaymentPage, NewVendorPaymentPage } from './pages/VendorPaymentFormPage';
import { VendorPaymentPage } from './pages/VendorPaymentPage';
import { VendorPaymentPrintPage } from './pages/VendorPaymentPrintPage';
import { VendorPaymentsPage } from './pages/VendorPaymentsPage';
import { ItemsPage } from './pages/ItemsPage';
import { PaymentTermsPage } from './pages/PaymentTermsPage';
import { EditRolePage, NewRolePage } from './pages/RoleFormPage';
import { newRoleSearchSchema } from './lib/roleForm';
import { RolesPage } from './pages/RolesPage';
import { TaxCodesPage } from './pages/TaxCodesPage';
import { UsersPage } from './pages/UsersPage';
import { FiscalYearsPage } from './pages/FiscalYearsPage';
import { GeneralLedgerPage } from './pages/GeneralLedgerPage';
import { GeneralLedgerPrintPage } from './pages/GeneralLedgerPrintPage';
import { HealthPage } from './pages/HealthPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { EditManualJournalPage, NewManualJournalPage } from './pages/ManualJournalFormPage';
import { ManualJournalPage } from './pages/ManualJournalPage';
import { ManualJournalsPage } from './pages/ManualJournalsPage';
import { ProfitAndLossPage } from './pages/ProfitAndLossPage';
import { ProfitAndLossPrintPage } from './pages/ProfitAndLossPrintPage';
import { EditCustomerDepositPage, NewCustomerDepositPage } from './pages/CustomerDepositFormPage';
import { CustomerDepositPage } from './pages/CustomerDepositPage';
import { CustomerDepositsPage } from './pages/CustomerDepositsPage';
import { CustomerDepositPrintPage } from './pages/CustomerDepositPrintPage';
import { EditSalesInvoicePage, NewSalesInvoicePage } from './pages/SalesInvoiceFormPage';
import { NewInvoiceHandoverPage } from './pages/InvoiceHandoverFormPage';
import { InvoiceHandoverPage } from './pages/InvoiceHandoverPage';
import { InvoiceHandoverPrintPage } from './pages/InvoiceHandoverPrintPage';
import { InvoiceHandoversPage } from './pages/InvoiceHandoversPage';
import { SalesInvoicePage } from './pages/SalesInvoicePage';
import { SalesInvoicePrintPage } from './pages/SalesInvoicePrintPage';
import { CashDisbursementPage } from './pages/CashDisbursementPage';
import { CashDisbursementPrintPage } from './pages/CashDisbursementPrintPage';
import {
  EditCashDisbursementPage,
  NewCashDisbursementPage,
} from './pages/CashDisbursementFormPage';
import { CashDisbursementsPage } from './pages/CashDisbursementsPage';
import { CashReceiptPage } from './pages/CashReceiptPage';
import { CashReceiptPrintPage } from './pages/CashReceiptPrintPage';
import { EditCashReceiptPage, NewCashReceiptPage } from './pages/CashReceiptFormPage';
import { CashReceiptsPage } from './pages/CashReceiptsPage';
import { CashTransferPage } from './pages/CashTransferPage';
import { EditCashTransferPage, NewCashTransferPage } from './pages/CashTransferFormPage';
import { CashTransfersPage } from './pages/CashTransfersPage';
import { SalesInvoicesPage } from './pages/SalesInvoicesPage';
import {
  EditOpeningReceivablePage,
  NewOpeningReceivablePage,
} from './pages/OpeningReceivableFormPage';
import { OpeningReceivablePage } from './pages/OpeningReceivablePage';
import { OpeningReceivablesPage } from './pages/OpeningReceivablesPage';
import { EditOpeningPayablePage, NewOpeningPayablePage } from './pages/OpeningPayableFormPage';
import { OpeningPayablePage } from './pages/OpeningPayablePage';
import { OpeningPayablesPage } from './pages/OpeningPayablesPage';
import { CustomerPaymentPage } from './pages/CustomerPaymentPage';
import { EditCustomerPaymentPage, NewCustomerPaymentPage } from './pages/CustomerPaymentFormPage';
import { CustomerPaymentPrintPage } from './pages/CustomerPaymentPrintPage';
import { CreditNotePrintPage } from './pages/CreditNotePrintPage';
import { DocumentBatchPrintPage } from './pages/DocumentBatchPrintPage';
import {
  CustomerDepositReceiptPage,
  CustomerPaymentReceiptPage,
  SalesInvoiceReceiptPage,
} from './pages/OfficialReceiptPrintPage';
import { CustomerPaymentsPage } from './pages/CustomerPaymentsPage';
import { CustomerRefundPage } from './pages/CustomerRefundPage';
import { EditCustomerRefundPage, NewCustomerRefundPage } from './pages/CustomerRefundFormPage';
import { CustomerRefundsPage } from './pages/CustomerRefundsPage';
import { CreditNotePage } from './pages/CreditNotePage';
import { EditCreditNotePage, NewCreditNotePage } from './pages/CreditNoteFormPage';
import { CreditNotesPage } from './pages/CreditNotesPage';
import { UnreceivedWithholdingCertificatesPrintPage } from './pages/UnreceivedWithholdingCertificatesPrintPage';
import { WithholdingCertificatesPage } from './pages/WithholdingCertificatesPage';
import { TrialBalancePage } from './pages/TrialBalancePage';
import { TrialBalancePrintPage } from './pages/TrialBalancePrintPage';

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
  component: HealthPage,
});

const companySettingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings/company',
  component: CompanySettingsPage,
});

const usersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings/users',
  validateSearch: statusAndTextSearchSchema,
  search: { middlewares: [stripSearchParams(statusAndTextSearchDefaults)] },
  component: UsersPage,
});

const rolesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings/roles',
  component: RolesPage,
});

const newRoleRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings/roles/new',
  validateSearch: newRoleSearchSchema,
  component: NewRolePage,
});

const roleRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings/roles/$roleId',
  component: EditRolePage,
});

const chartOfAccountsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/accounts',
  validateSearch: accountSearchSchema,
  search: { middlewares: [stripSearchParams(accountSearchDefaults)] },
  component: ChartOfAccountsPage,
});

const accountMappingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/account-mappings',
  component: AccountMappingsPage,
});

const costCentersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/cost-centers',
  validateSearch: statusSearchSchema,
  search: { middlewares: [stripSearchParams(statusSearchDefaults)] },
  component: CostCentersPage,
});

const cashAccountsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/accounts',
  validateSearch: statusSearchSchema,
  search: { middlewares: [stripSearchParams(statusSearchDefaults)] },
  component: CashAccountsPage,
});

const bankReconciliationsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/reconciliations',
  validateSearch: bankReconciliationSearchSchema,
  component: BankReconciliationsPage,
});

const bankReconciliationRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/reconciliations/$bankReconciliationId',
  component: BankReconciliationPage,
});

const customersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customers',
  validateSearch: statusAndTextSearchSchema,
  search: { middlewares: [stripSearchParams(statusAndTextSearchDefaults)] },
  component: CustomersPage,
});

const newCustomerRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customers/new',
  component: NewCustomerPage,
});

const customerRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customers/$customerId',
  component: EditCustomerPage,
});

const vendorsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/vendors',
  validateSearch: statusAndTextSearchSchema,
  search: { middlewares: [stripSearchParams(statusAndTextSearchDefaults)] },
  component: VendorsPage,
});

const newVendorRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/vendors/new',
  component: NewVendorPage,
});

const vendorRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/vendors/$vendorId',
  component: EditVendorPage,
});

const apBillsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/bills',
  validateSearch: apBillSearchSchema,
  search: { middlewares: [stripSearchParams(apBillSearchDefaults)] },
  component: APBillsPage,
});

const newAPBillRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/bills/new',
  validateSearch: newAPBillSearchSchema,
  component: NewAPBillPage,
});

const apBillRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/bills/$apBillId',
  component: APBillPage,
});

const editAPBillRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/bills/$apBillId/edit',
  component: EditAPBillPage,
});

const vendorDepositsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/deposits',
  validateSearch: apBillSearchSchema,
  search: { middlewares: [stripSearchParams(apBillSearchDefaults)] },
  component: VendorDepositsPage,
});

const newVendorDepositRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/deposits/new',
  component: NewVendorDepositPage,
});

const vendorDepositRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/deposits/$vendorDepositId',
  component: VendorDepositPage,
});

const editVendorDepositRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/deposits/$vendorDepositId/edit',
  component: EditVendorDepositPage,
});

const vendorWithholdingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/withholding-certificates',
  validateSearch: vendorWithholdingSearchSchema,
  search: { middlewares: [stripSearchParams(vendorWithholdingSearchDefaults)] },
  component: VendorWithholdingsPage,
});

const vendorPaymentsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/payments',
  validateSearch: vendorPaymentSearchSchema,
  search: { middlewares: [stripSearchParams(vendorPaymentSearchDefaults)] },
  component: VendorPaymentsPage,
});

const newVendorPaymentRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/payments/new',
  validateSearch: newVendorPaymentSearchSchema,
  component: NewVendorPaymentPage,
});

const vendorPaymentRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/payments/$vendorPaymentId',
  component: VendorPaymentPage,
});

const editVendorPaymentRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/payments/$vendorPaymentId/edit',
  component: EditVendorPaymentPage,
});

const paymentTermsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/payment-terms',
  validateSearch: statusSearchSchema,
  search: { middlewares: [stripSearchParams(statusSearchDefaults)] },
  component: PaymentTermsPage,
});

const itemsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/items',
  validateSearch: statusAndTextSearchSchema,
  search: { middlewares: [stripSearchParams(statusAndTextSearchDefaults)] },
  component: ItemsPage,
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
  component: InvoiceHandoversPage,
});

const newInvoiceHandoverRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/invoice-handovers/new',
  validateSearch: newHandoverSearchSchema,
  component: NewInvoiceHandoverPage,
});

const invoiceHandoverRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/invoice-handovers/$invoiceHandoverId',
  component: InvoiceHandoverPage,
});

const salesInvoicesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/invoices',
  validateSearch: salesInvoiceSearchSchema,
  search: { middlewares: [stripSearchParams(salesInvoiceSearchDefaults)] },
  component: SalesInvoicesPage,
});

const newSalesInvoiceRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/invoices/new',
  validateSearch: newSalesInvoiceSearchSchema,
  component: NewSalesInvoicePage,
});

const salesInvoiceRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/invoices/$salesInvoiceId',
  component: SalesInvoicePage,
});

const editSalesInvoiceRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/invoices/$salesInvoiceId/edit',
  component: EditSalesInvoicePage,
});

const customerDepositsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/deposits',
  validateSearch: salesInvoiceSearchSchema,
  search: { middlewares: [stripSearchParams(salesInvoiceSearchDefaults)] },
  component: CustomerDepositsPage,
});

const newCustomerDepositRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/deposits/new',
  component: NewCustomerDepositPage,
});

const customerDepositRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/deposits/$customerDepositId',
  component: CustomerDepositPage,
});

const editCustomerDepositRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/deposits/$customerDepositId/edit',
  component: EditCustomerDepositPage,
});

const openingReceivablesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/opening-receivables',
  validateSearch: openingReceivableSearchSchema,
  search: { middlewares: [stripSearchParams(openingReceivableSearchDefaults)] },
  component: OpeningReceivablesPage,
});

const newOpeningReceivableRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/opening-receivables/new',
  component: NewOpeningReceivablePage,
});

const openingReceivableRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/opening-receivables/$openingReceivableId',
  component: OpeningReceivablePage,
});

const editOpeningReceivableRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/opening-receivables/$openingReceivableId/edit',
  component: EditOpeningReceivablePage,
});

const openingPayablesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/opening-payables',
  validateSearch: openingPayableSearchSchema,
  search: { middlewares: [stripSearchParams(openingPayableSearchDefaults)] },
  component: OpeningPayablesPage,
});

const newOpeningPayableRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/opening-payables/new',
  component: NewOpeningPayablePage,
});

const openingPayableRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/opening-payables/$openingPayableId',
  component: OpeningPayablePage,
});

const editOpeningPayableRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/opening-payables/$openingPayableId/edit',
  component: EditOpeningPayablePage,
});

const customerPaymentsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-payments',
  validateSearch: customerPaymentSearchSchema,
  search: { middlewares: [stripSearchParams(customerPaymentSearchDefaults)] },
  component: CustomerPaymentsPage,
});

const newCustomerPaymentRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-payments/new',
  validateSearch: newCustomerPaymentSearchSchema,
  component: NewCustomerPaymentPage,
});

const customerPaymentRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-payments/$customerPaymentId',
  component: CustomerPaymentPage,
});

const editCustomerPaymentRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-payments/$customerPaymentId/edit',
  component: EditCustomerPaymentPage,
});

const customerRefundsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-refunds',
  validateSearch: customerRefundSearchSchema,
  search: { middlewares: [stripSearchParams(customerRefundSearchDefaults)] },
  component: CustomerRefundsPage,
});

const newCustomerRefundRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-refunds/new',
  component: NewCustomerRefundPage,
});

const customerRefundRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-refunds/$customerRefundId',
  component: CustomerRefundPage,
});

const editCustomerRefundRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/customer-refunds/$customerRefundId/edit',
  component: EditCustomerRefundPage,
});

const creditNotesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/credit-notes',
  validateSearch: creditNoteSearchSchema,
  search: { middlewares: [stripSearchParams(creditNoteSearchDefaults)] },
  component: CreditNotesPage,
});

const newCreditNoteRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/credit-notes/new',
  validateSearch: newCreditNoteSearchSchema,
  component: NewCreditNotePage,
});

const creditNoteRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/credit-notes/$creditNoteId',
  component: CreditNotePage,
});

const editCreditNoteRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/credit-notes/$creditNoteId/edit',
  component: EditCreditNotePage,
});

const withholdingCertificatesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/withholding-certificates',
  validateSearch: withholdingCertificateSearchSchema,
  search: { middlewares: [stripSearchParams(withholdingCertificateSearchDefaults)] },
  component: WithholdingCertificatesPage,
});

const cashDisbursementsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/disbursements',
  validateSearch: cashMovementSearchSchema,
  search: { middlewares: [stripSearchParams(cashMovementSearchDefaults)] },
  component: CashDisbursementsPage,
});

const newCashDisbursementRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/disbursements/new',
  component: NewCashDisbursementPage,
});

const cashDisbursementRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/disbursements/$cashDisbursementId',
  component: CashDisbursementPage,
});

const editCashDisbursementRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/disbursements/$cashDisbursementId/edit',
  component: EditCashDisbursementPage,
});

const cashReceiptsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/receipts',
  validateSearch: cashMovementSearchSchema,
  search: { middlewares: [stripSearchParams(cashMovementSearchDefaults)] },
  component: CashReceiptsPage,
});

const newCashReceiptRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/receipts/new',
  component: NewCashReceiptPage,
});

const cashReceiptRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/receipts/$cashReceiptId',
  component: CashReceiptPage,
});

const editCashReceiptRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/receipts/$cashReceiptId/edit',
  component: EditCashReceiptPage,
});

const cashTransfersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/transfers',
  validateSearch: cashTransferSearchSchema,
  search: { middlewares: [stripSearchParams(cashMovementSearchDefaults)] },
  component: CashTransfersPage,
});

const newCashTransferRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/transfers/new',
  component: NewCashTransferPage,
});

const cashTransferRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/transfers/$cashTransferId',
  component: CashTransferPage,
});

const editCashTransferRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cash-bank/transfers/$cashTransferId/edit',
  component: EditCashTransferPage,
});

const taxCodesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/tax-codes',
  validateSearch: statusSearchSchema,
  search: { middlewares: [stripSearchParams(statusSearchDefaults)] },
  component: TaxCodesPage,
});

const fiscalYearsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/fiscal-years',
  validateSearch: fiscalYearSearchSchema,
  search: { middlewares: [stripSearchParams(fiscalYearSearchDefaults)] },
  component: FiscalYearsPage,
});

const manualJournalsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/manual-journals',
  validateSearch: manualJournalSearchSchema,
  search: { middlewares: [stripSearchParams(manualJournalSearchDefaults)] },
  component: ManualJournalsPage,
});

const newManualJournalRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/manual-journals/new',
  validateSearch: newManualJournalSearchSchema,
  component: NewManualJournalPage,
});

const manualJournalRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/manual-journals/$manualJournalId',
  component: ManualJournalPage,
});

const editManualJournalRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/manual-journals/$manualJournalId/edit',
  component: EditManualJournalPage,
});

const generalLedgerRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/general-ledger',
  validateSearch: generalLedgerSearchSchema,
  search: { middlewares: [stripSearchParams(generalLedgerSearchDefaults)] },
  component: GeneralLedgerPage,
});

const balanceSheetRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/balance-sheet',
  validateSearch: balanceSheetSearchSchema,
  search: { middlewares: [stripSearchParams(balanceSheetSearchDefaults)] },
  component: BalanceSheetPage,
});

const receivablesAgingRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/sales/receivables-aging',
  validateSearch: agingSearchSchema,
  search: { middlewares: [stripSearchParams(agingSearchDefaults)] },
  component: ReceivablesAgingPage,
});

const payablesAgingRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/purchasing/payables-aging',
  validateSearch: agingSearchSchema,
  search: { middlewares: [stripSearchParams(agingSearchDefaults)] },
  component: PayablesAgingPage,
});

const profitAndLossRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/profit-and-loss',
  validateSearch: profitAndLossSearchSchema,
  search: { middlewares: [stripSearchParams(profitAndLossSearchDefaults)] },
  component: ProfitAndLossPage,
});

const cashFlowRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/cash-flow',
  validateSearch: cashFlowSearchSchema,
  search: { middlewares: [stripSearchParams(cashFlowSearchDefaults)] },
  component: CashFlowPage,
});

const vatReportRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/vat-report',
  validateSearch: vatSearchSchema,
  search: { middlewares: [stripSearchParams(vatSearchDefaults)] },
  component: VATReportPage,
});

const trialBalanceRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finance/trial-balance',
  validateSearch: trialBalanceSearchSchema,
  search: { middlewares: [stripSearchParams(trialBalanceSearchDefaults)] },
  component: TrialBalancePage,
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
  component: TrialBalancePrintPage,
});

const generalLedgerPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/finance/general-ledger',
  validateSearch: generalLedgerPrintSearchSchema,
  search: { middlewares: [stripSearchParams(generalLedgerPrintSearchDefaults)] },
  component: GeneralLedgerPrintPage,
});

const profitAndLossPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/finance/profit-and-loss',
  validateSearch: profitAndLossSearchSchema,
  search: { middlewares: [stripSearchParams(profitAndLossSearchDefaults)] },
  component: ProfitAndLossPrintPage,
});

const cashFlowPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/finance/cash-flow',
  validateSearch: cashFlowSearchSchema,
  search: { middlewares: [stripSearchParams(cashFlowSearchDefaults)] },
  component: CashFlowPrintPage,
});

const vatReportPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/finance/vat-report',
  validateSearch: vatSearchSchema,
  search: { middlewares: [stripSearchParams(vatSearchDefaults)] },
  component: VATReportPrintPage,
});

const balanceSheetPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/finance/balance-sheet',
  validateSearch: balanceSheetSearchSchema,
  search: { middlewares: [stripSearchParams(balanceSheetSearchDefaults)] },
  component: BalanceSheetPrintPage,
});

const receivablesAgingPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/receivables-aging',
  validateSearch: agingSearchSchema,
  search: { middlewares: [stripSearchParams(agingSearchDefaults)] },
  component: ReceivablesAgingPrintPage,
});

const payablesAgingPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/purchasing/payables-aging',
  validateSearch: agingSearchSchema,
  search: { middlewares: [stripSearchParams(agingSearchDefaults)] },
  component: PayablesAgingPrintPage,
});

const unreceivedWithholdingCertificatesPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/unreceived-withholding-certificates',
  validateSearch: unreceivedReportSearchSchema,
  search: { middlewares: [stripSearchParams(unreceivedReportSearchDefaults)] },
  component: UnreceivedWithholdingCertificatesPrintPage,
});

const invoiceHandoverPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/invoice-handovers/$invoiceHandoverId',
  component: InvoiceHandoverPrintPage,
});

const salesInvoicePrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/invoices/$salesInvoiceId',
  component: SalesInvoicePrintPage,
});

const salesInvoiceReceiptRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/invoices/$salesInvoiceId/receipt',
  component: SalesInvoiceReceiptPage,
});

const customerDepositPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/deposits/$customerDepositId',
  component: CustomerDepositPrintPage,
});

const customerDepositReceiptRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/deposits/$customerDepositId/receipt',
  component: CustomerDepositReceiptPage,
});

const customerPaymentReceiptRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/customer-payments/$customerPaymentId/receipt',
  component: CustomerPaymentReceiptPage,
});

const customerPaymentPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/customer-payments/$customerPaymentId',
  component: CustomerPaymentPrintPage,
});

const vendorPaymentPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/purchasing/payments/$vendorPaymentId',
  component: VendorPaymentPrintPage,
});

const creditNotePrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/sales/credit-notes/$creditNoteId',
  component: CreditNotePrintPage,
});

const cashDisbursementPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/cash-bank/disbursements/$cashDisbursementId',
  component: CashDisbursementPrintPage,
});

const cashReceiptPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/cash-bank/receipts/$cashReceiptId',
  component: CashReceiptPrintPage,
});

const documentBatchPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/documents',
  validateSearch: printBatchSearchSchema,
  component: DocumentBatchPrintPage,
});

const bankReconciliationPrintRoute = createRoute({
  getParentRoute: () => printRoute,
  path: '/cash-bank/reconciliations/$bankReconciliationId',
  component: BankReconciliationPrintPage,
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
