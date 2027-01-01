import createClient, { type Middleware } from 'openapi-fetch';

import type { components, paths } from './schema';

export type Health = components['schemas']['Health'];
export type Me = components['schemas']['Me'];
export type SignInBrand = components['schemas']['SignInBrand'];
export type LoginRequest = components['schemas']['LoginRequest'];
export type ChangePasswordRequest = components['schemas']['ChangePasswordRequest'];
export type Permission = components['schemas']['Permission'];
export type SearchResults = components['schemas']['SearchResults'];
export type SearchKind = components['schemas']['SearchKind'];
export type SearchDocument = components['schemas']['SearchDocument'];
export type SearchParty = components['schemas']['SearchParty'];
export type CompanySettings = components['schemas']['CompanySettings'];
export type UpdateCompanySettingsRequest = components['schemas']['UpdateCompanySettingsRequest'];
export type FieldError = components['schemas']['FieldError'];
export type Account = components['schemas']['Account'];
export type AccountType = components['schemas']['AccountType'];
export type ReportLine = components['schemas']['ReportLine'];
export type ReportLineCode = components['schemas']['ReportLineCode'];
export type AccountMapping = components['schemas']['AccountMapping'];
export type AccountMappingCode = components['schemas']['AccountMappingCode'];
export type UpdateAccountMappingRequest = components['schemas']['UpdateAccountMappingRequest'];
export type AccountTreeNode = components['schemas']['AccountTreeNode'];
export type CreateAccountRequest = components['schemas']['CreateAccountRequest'];
export type UpdateAccountRequest = components['schemas']['UpdateAccountRequest'];
export type CostCenter = components['schemas']['CostCenter'];
export type CostCenterPage = components['schemas']['CostCenterPage'];
export type CreateCostCenterRequest = components['schemas']['CreateCostCenterRequest'];
export type UpdateCostCenterRequest = components['schemas']['UpdateCostCenterRequest'];
export type TaxCode = components['schemas']['TaxCode'];
export type TaxCodePage = components['schemas']['TaxCodePage'];
export type CreateTaxCodeRequest = components['schemas']['CreateTaxCodeRequest'];
export type UpdateTaxCodeRequest = components['schemas']['UpdateTaxCodeRequest'];
export type Customer = components['schemas']['Customer'];
export type VATCollector = components['schemas']['VATCollector'];
export type CustomerPage = components['schemas']['CustomerPage'];
export type CreateCustomerRequest = components['schemas']['CreateCustomerRequest'];
export type UpdateCustomerRequest = components['schemas']['UpdateCustomerRequest'];
export type CustomerFormOptions = components['schemas']['CustomerFormOptions'];
export type Vendor = components['schemas']['Vendor'];
export type VendorPage = components['schemas']['VendorPage'];
export type VendorType = components['schemas']['VendorType'];
export type CreateVendorRequest = components['schemas']['CreateVendorRequest'];
export type UpdateVendorRequest = components['schemas']['UpdateVendorRequest'];
export type VendorFormOptions = components['schemas']['VendorFormOptions'];
export type APBill = components['schemas']['APBill'];
export type APBillLine = components['schemas']['APBillLine'];
export type APBillDeduction = components['schemas']['APBillDeduction'];
export type APBillDeposit = components['schemas']['APBillDeposit'];
export type OpenVendorDeposit = components['schemas']['OpenVendorDeposit'];
export type APBillInput = components['schemas']['APBillInput'];
export type APBillSummary = components['schemas']['APBillSummary'];
export type APBillPage = components['schemas']['APBillPage'];
export type APBillFormOptions = components['schemas']['APBillFormOptions'];
export type APBillFilterOptions = components['schemas']['APBillFilterOptions'];
export type VendorDeposit = components['schemas']['VendorDeposit'];
export type VendorDepositInput = components['schemas']['VendorDepositInput'];
export type VendorDepositFormOptions = components['schemas']['VendorDepositFormOptions'];
export type VendorRef = components['schemas']['VendorRef'];
export type VendorPayment = components['schemas']['VendorPayment'];
export type VendorPaymentAllocation = components['schemas']['VendorPaymentAllocation'];
export type VendorPaymentInput = components['schemas']['VendorPaymentInput'];
export type VendorPaymentSummary = components['schemas']['VendorPaymentSummary'];
export type VendorPaymentPage = components['schemas']['VendorPaymentPage'];
export type VendorPaymentFormOptions = components['schemas']['VendorPaymentFormOptions'];
export type VendorPaymentFilterOptions = components['schemas']['VendorPaymentFilterOptions'];
export type OpenBill = components['schemas']['OpenBill'];
export type APBillSettlement = components['schemas']['APBillSettlement'];
export type BillableVendor = components['schemas']['BillableVendor'];
export type PaymentTerm = components['schemas']['PaymentTerm'];
export type PaymentTermPage = components['schemas']['PaymentTermPage'];
export type PaymentTermRef = components['schemas']['PaymentTermRef'];
export type PaymentTermFields = components['schemas']['PaymentTermFields'];
export type UpdatePaymentTermRequest = components['schemas']['UpdatePaymentTermRequest'];
export type Item = components['schemas']['Item'];
export type ItemPage = components['schemas']['ItemPage'];
export type ItemFormOptions = components['schemas']['ItemFormOptions'];
export type CreateItemRequest = components['schemas']['CreateItemRequest'];
export type UpdateItemRequest = components['schemas']['UpdateItemRequest'];
export type TaxCodeRef = components['schemas']['TaxCodeRef'];
export type CashAccount = components['schemas']['CashAccount'];
export type CashAccountKind = components['schemas']['CashAccountKind'];
export type CashAccountPage = components['schemas']['CashAccountPage'];
export type CashAccountFormOptions = components['schemas']['CashAccountFormOptions'];
export type CashAccountRef = components['schemas']['CashAccountRef'];
export type BankReconciliation = components['schemas']['BankReconciliation'];
export type BankReconciliationLine = components['schemas']['BankReconciliationLine'];
export type BankReconciliationSummary = components['schemas']['BankReconciliationSummary'];
export type BankReconciliationPage = components['schemas']['BankReconciliationPage'];
export type BankReconciliationFormOptions = components['schemas']['BankReconciliationFormOptions'];
export type CreateBankReconciliationRequest =
  components['schemas']['CreateBankReconciliationRequest'];
export type UpdateBankReconciliationRequest =
  components['schemas']['UpdateBankReconciliationRequest'];
export type CreateCashAccountRequest = components['schemas']['CreateCashAccountRequest'];
export type UpdateCashAccountRequest = components['schemas']['UpdateCashAccountRequest'];
export type FiscalYear = components['schemas']['FiscalYear'];
export type FiscalPeriod = components['schemas']['FiscalPeriod'];
export type FiscalPeriodCloseWarning = components['schemas']['FiscalPeriodCloseWarning'];
export type FiscalYearPage = components['schemas']['FiscalYearPage'];
export type CreateFiscalYearRequest = components['schemas']['CreateFiscalYearRequest'];
export type ErrorCode = components['schemas']['ErrorCode'];
export type PendingDocument = components['schemas']['PendingDocument'];
export type ReceivableMismatch = components['schemas']['ReceivableMismatch'];
export type DocumentStatus = components['schemas']['DocumentStatus'];
export type DocumentTrail = components['schemas']['DocumentTrail'];
export type ApprovalState = components['schemas']['ApprovalState'];
export type ApprovalSettings = components['schemas']['ApprovalSettings'];
export type ApprovableDocumentType = components['schemas']['ApprovableDocumentType'];
export type UpdateApprovalSettingsRequest = components['schemas']['UpdateApprovalSettingsRequest'];
export type ManualJournal = components['schemas']['ManualJournal'];
export type ManualJournalSummary = components['schemas']['ManualJournalSummary'];
export type ManualJournalPage = components['schemas']['ManualJournalPage'];
export type ManualJournalInput = components['schemas']['ManualJournalInput'];
export type ManualJournalLineInput = components['schemas']['ManualJournalLineInput'];
export type ManualJournalFormOptions = components['schemas']['ManualJournalFormOptions'];
export type JournalSide = components['schemas']['JournalSide'];
export type AccountRef = components['schemas']['AccountRef'];
export type CostCenterRef = components['schemas']['CostCenterRef'];
export type Role = components['schemas']['Role'];
export type RoleDetail = components['schemas']['RoleDetail'];
export type RoleList = components['schemas']['RoleList'];
export type User = components['schemas']['User'];
export type UserPage = components['schemas']['UserPage'];
export type CreateUserRequest = components['schemas']['CreateUserRequest'];
export type UserWithTemporaryPassword = components['schemas']['UserWithTemporaryPassword'];
export type UpdateUserRequest = components['schemas']['UpdateUserRequest'];
export type CreateRoleRequest = components['schemas']['CreateRoleRequest'];
export type UpdateRoleRequest = components['schemas']['UpdateRoleRequest'];
export type ManualJournalLine = components['schemas']['ManualJournalLine'];
export type ManualJournalLink = components['schemas']['ManualJournalLink'];
export type AccrualReversalRef = components['schemas']['AccrualReversalRef'];
export type JournalEntry = components['schemas']['JournalEntry'];
export type JournalEntryLine = components['schemas']['JournalEntryLine'];
export type JournalPreview = components['schemas']['JournalPreview'];
export type Currency = components['schemas']['Currency'];
export type Balance = components['schemas']['Balance'];
export type GeneralLedger = components['schemas']['GeneralLedger'];
export type GeneralLedgerLine = components['schemas']['GeneralLedgerLine'];
export type ProfitAndLoss = components['schemas']['ProfitAndLoss'];
export type CashFlow = components['schemas']['CashFlow'];
export type CashFlowRow = components['schemas']['CashFlowRow'];
export type VATReport = components['schemas']['VATReport'];
export type VATRow = components['schemas']['VATRow'];
export type VATSection = components['schemas']['VATSection'];
export type VATLedger = components['schemas']['VATLedger'];
export type BalanceSheet = components['schemas']['BalanceSheet'];
export type BalanceSheetRow = components['schemas']['BalanceSheetRow'];
export type ReceivablesAging = components['schemas']['ReceivablesAging'];
export type AgingAmounts = components['schemas']['AgingAmounts'];
export type AgingInvoice = components['schemas']['AgingInvoice'];
export type AgingBill = components['schemas']['AgingBill'];
export type PayablesAging = components['schemas']['PayablesAging'];
export type ProfitAndLossRow = components['schemas']['ProfitAndLossRow'];
export type ReportAccount = components['schemas']['ReportAccount'];
export type GeneralLedgerOptions = components['schemas']['GeneralLedgerOptions'];
export type TrialBalance = components['schemas']['TrialBalance'];
export type TrialBalanceRow = components['schemas']['TrialBalanceRow'];
export type SalesInvoice = components['schemas']['SalesInvoice'];
export type SalesInvoiceLine = components['schemas']['SalesInvoiceLine'];
export type SalesInvoiceInput = components['schemas']['SalesInvoiceInput'];
export type SalesInvoiceSummary = components['schemas']['SalesInvoiceSummary'];
export type TaxInvoiceInput = components['schemas']['TaxInvoiceInput'];
export type OpenCustomerDeposit = components['schemas']['OpenCustomerDeposit'];
export type LastPrice = components['schemas']['LastPrice'];
export type SalesInvoiceReview = components['schemas']['SalesInvoiceReview'];
export type CustomerDepositDeduction = components['schemas']['CustomerDepositDeduction'];
export type SalesInvoicePage = components['schemas']['SalesInvoicePage'];
export type DocumentListSummary = components['schemas']['DocumentListSummary'];
export type SalesInvoiceFormOptions = components['schemas']['SalesInvoiceFormOptions'];
export type SalesInvoiceFilterOptions = components['schemas']['SalesInvoiceFilterOptions'];
export type CustomerDeposit = components['schemas']['CustomerDeposit'];
export type CustomerDepositInput = components['schemas']['CustomerDepositInput'];
export type CustomerDepositFormOptions = components['schemas']['CustomerDepositFormOptions'];
export type OpeningReceivable = components['schemas']['OpeningReceivable'];
export type OpeningReceivableLine = components['schemas']['OpeningReceivableLine'];
export type OpeningReceivableInput = components['schemas']['OpeningReceivableInput'];
export type OpeningReceivableSummary = components['schemas']['OpeningReceivableSummary'];
export type OpeningReceivablePage = components['schemas']['OpeningReceivablePage'];
export type OpeningReceivableFormOptions = components['schemas']['OpeningReceivableFormOptions'];
export type BillKind = components['schemas']['BillKind'];
export type OpeningPayable = components['schemas']['OpeningPayable'];
export type OpeningPayableLine = components['schemas']['OpeningPayableLine'];
export type OpeningPayableInput = components['schemas']['OpeningPayableInput'];
export type OpeningPayableSummary = components['schemas']['OpeningPayableSummary'];
export type OpeningPayablePage = components['schemas']['OpeningPayablePage'];
export type OpeningPayableFormOptions = components['schemas']['OpeningPayableFormOptions'];
export type CustomerPayment = components['schemas']['CustomerPayment'];
export type CustomerPaymentAllocation = components['schemas']['CustomerPaymentAllocation'];
export type CustomerPaymentInput = components['schemas']['CustomerPaymentInput'];
export type CustomerPaymentSummary = components['schemas']['CustomerPaymentSummary'];
export type CustomerPaymentPage = components['schemas']['CustomerPaymentPage'];
export type CustomerPaymentFormOptions = components['schemas']['CustomerPaymentFormOptions'];
export type CustomerPaymentFilterOptions = components['schemas']['CustomerPaymentFilterOptions'];
export type CustomerRefund = components['schemas']['CustomerRefund'];
export type CustomerRefundInput = components['schemas']['CustomerRefundInput'];
export type CustomerRefundSummary = components['schemas']['CustomerRefundSummary'];
export type CustomerRefundPage = components['schemas']['CustomerRefundPage'];
export type CustomerRefundFormOptions = components['schemas']['CustomerRefundFormOptions'];
export type CustomerRefundFilterOptions = components['schemas']['CustomerRefundFilterOptions'];
export type RefundCreditSource = components['schemas']['RefundCreditSource'];
export type CreditNote = components['schemas']['CreditNote'];
export type CreditNoteLine = components['schemas']['CreditNoteLine'];
export type CreditNoteInvoiceTax = components['schemas']['CreditNoteInvoiceTax'];
export type CreditNoteInput = components['schemas']['CreditNoteInput'];
export type CreditNoteSummary = components['schemas']['CreditNoteSummary'];
export type CreditNotePage = components['schemas']['CreditNotePage'];
export type CreditNoteFilterOptions = components['schemas']['CreditNoteFilterOptions'];
export type CreditNoteFormOptions = components['schemas']['CreditNoteFormOptions'];
export type CancellableInvoice = components['schemas']['CancellableInvoice'];
export type CancellableLine = components['schemas']['CancellableLine'];
export type OpenInvoice = components['schemas']['OpenInvoice'];
export type CustomerCredit = components['schemas']['CustomerCredit'];
export type CreditSource = components['schemas']['CreditSource'];
export type WithholdingCertificate = components['schemas']['WithholdingCertificate'];
export type WithholdingCertificatePage = components['schemas']['WithholdingCertificatePage'];
export type WithholdingCertificateStatus = components['schemas']['WithholdingCertificateStatus'];
export type WithholdingCertificateFilterOptions =
  components['schemas']['WithholdingCertificateFilterOptions'];
export type ReceiveWithholdingCertificatesInput =
  components['schemas']['ReceiveWithholdingCertificatesInput'];
export type VendorWithholding = components['schemas']['VendorWithholding'];
export type VendorWithholdingPage = components['schemas']['VendorWithholdingPage'];
export type RecordVendorWithholdingInput = components['schemas']['RecordVendorWithholdingInput'];
export type UnreceivedWithholdingCertificates =
  components['schemas']['UnreceivedWithholdingCertificates'];
export type UnreceivedWithholdingCertificateAging =
  components['schemas']['UnreceivedWithholdingCertificateAging'];
export type InvoiceKind = components['schemas']['InvoiceKind'];
export type BilledCustomer = components['schemas']['BilledCustomer'];
export type Settlement = components['schemas']['Settlement'];
export type SettlementStatus = components['schemas']['SettlementStatus'];
export type CashMovementCashAccount = components['schemas']['CashMovementCashAccount'];
export type CashMovementLine = components['schemas']['CashMovementLine'];
export type CashMovementLineInput = components['schemas']['CashMovementLineInput'];
export type CashMovementFormOptions = components['schemas']['CashMovementFormOptions'];
export type CashMovementFilterOptions = components['schemas']['CashMovementFilterOptions'];
export type CashDisbursement = components['schemas']['CashDisbursement'];
export type CashDisbursementInput = components['schemas']['CashDisbursementInput'];
export type CashDisbursementSummary = components['schemas']['CashDisbursementSummary'];
export type CashDisbursementPage = components['schemas']['CashDisbursementPage'];
export type CashReceipt = components['schemas']['CashReceipt'];
export type CashReceiptInput = components['schemas']['CashReceiptInput'];
export type CashReceiptSummary = components['schemas']['CashReceiptSummary'];
export type CashReceiptPage = components['schemas']['CashReceiptPage'];
export type CashTransfer = components['schemas']['CashTransfer'];
export type CashTransferInput = components['schemas']['CashTransferInput'];
export type CashTransferSummary = components['schemas']['CashTransferSummary'];
export type CashTransferPage = components['schemas']['CashTransferPage'];
export type CashTransferFormOptions = components['schemas']['CashTransferFormOptions'];
export type CashTransferFeeBearer = components['schemas']['CashTransferFeeBearer'];
export type InvoiceCustomer = components['schemas']['InvoiceCustomer'];
export type InvoiceItem = components['schemas']['InvoiceItem'];
export type InvoiceTaxCode = components['schemas']['InvoiceTaxCode'];
export type CustomerRef = components['schemas']['CustomerRef'];
export type InvoiceHandover = components['schemas']['InvoiceHandover'];
export type InvoiceHandoverStatus = components['schemas']['InvoiceHandoverStatus'];
export type InvoiceHandoverEnclosure = components['schemas']['InvoiceHandoverEnclosure'];
export type InvoiceHandoverInvoice = components['schemas']['InvoiceHandoverInvoice'];
export type InvoiceHandoverSummary = components['schemas']['InvoiceHandoverSummary'];
export type InvoiceHandoverPage = components['schemas']['InvoiceHandoverPage'];
export type InvoiceHandoverListSummary = components['schemas']['InvoiceHandoverListSummary'];
export type InvoiceHandoverFormOptions = components['schemas']['InvoiceHandoverFormOptions'];
export type CreateInvoiceHandoverRequest = components['schemas']['CreateInvoiceHandoverRequest'];

const loginPath = '/api/v1/auth/login';

/** Thrown for any API 401 except a failed login: the Session is gone and the User must sign in again. */
export class UnauthenticatedError extends Error {
  constructor() {
    super('Session tidak valid');
    this.name = 'UnauthenticatedError';
  }
}

// A failed login is also a 401, but it is an answer for the login form, not a lost Session.
const rejectLostSession: Middleware = {
  onResponse({ response, schemaPath }) {
    if (response.status === 401 && schemaPath !== loginPath) {
      throw new UnauthenticatedError();
    }
    return undefined;
  },
};

// The SPA is always served from the same origin as the API (ADR 0002 / ADR 0006).
// `fetch` is resolved per request rather than captured at import time, so interceptors
// installed later (MSW in tests) see every call.
export const api = createClient<paths>({
  baseUrl: window.location.origin,
  fetch: (request) => globalThis.fetch(request),
});
api.use(rejectLostSession);
