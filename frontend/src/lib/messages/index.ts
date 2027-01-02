// Seluruh teks UI dipusatkan di sini agar kelak mudah dipindah ke library i18n.
import {
  appName,
  rejected,
  noPermission,
  retry,
  busy,
  printLoadFailed,
  sessionLoadFailed,
  openLatest,
  openLatestQuestion,
  losesInput,
  reopenForLatest,
  changedBy,
  unsavedChanges,
  date,
  loadingChoice,
  unknownChoice,
  unknownPage,
  brokenPage,
  forbidden,
  health,
} from './app.ts';
import { auth, sessionExpired, password } from './auth.ts';
import { users, temporaryPassword } from './users.ts';
import {
  documentStatus,
  sourceDocument,
  taxInvoiceVoid,
  returnForm,
  voidForm,
} from './sourceDocument.ts';
import { lastPrice } from './lastPrice.ts';
import { documentChecks } from './documentChecks.ts';
import { masterPage, statusFilter, masterRecords } from './masters.ts';
import { documentForm } from './documentForm.ts';
import { documentList } from './documentList.ts';
import { search } from './search.ts';
import { help, helpPages, shortcuts } from './help.ts';
import { nav } from './nav.ts';
import { reports } from './reports.ts';
import { vatReport } from './vatReport.ts';
import { receivablesAging } from './receivablesAging.ts';
import { payablesAging } from './payablesAging.ts';
import { companySignature, companySettings } from './companySettings.ts';
import { roles } from './roles.ts';
import { accountMappings } from './accountMappings.ts';
import { approvalSettings } from './approvalSettings.ts';
import { accounts } from './accounts.ts';
import { costCenters } from './costCenters.ts';
import { taxCodes } from './taxCodes.ts';
import { cashAccounts } from './cashAccounts.ts';
import { bankReconciliations } from './bankReconciliations.ts';
import { customers } from './customers.ts';
import { vendors } from './vendors.ts';
import { paymentTerms } from './paymentTerms.ts';
import { items } from './items.ts';
import { fiscalPeriods } from './fiscalPeriods.ts';
import { manualJournals } from './manualJournals.ts';
import { cashDisbursements, cashDisbursementPrint } from './cashDisbursements.ts';
import { cashReceipts, cashReceiptPrint } from './cashReceipts.ts';
import { cashTransfers } from './cashTransfers.ts';
import { officialReceipt, salesInvoicePrint, salesInvoices, settlement } from './salesInvoices.ts';
import { customerDepositPrint, customerDeposits } from './customerDeposits.ts';
import { invoiceHandovers, invoiceHandoverPrint } from './invoiceHandovers.ts';
import { journalPreview } from './journalPreview.ts';
import { documentQueue } from './documentQueue.ts';
import { journalEntry } from './journalEntry.ts';
import { apBills } from './apBills.ts';
import { vendorDeposits } from './vendorDeposits.ts';
import { vendorPayments, vendorPaymentPrint } from './vendorPayments.ts';
import { openingReceivables } from './openingReceivables.ts';
import { openingPayables } from './openingPayables.ts';
import { creditNotes, creditNotePrint } from './creditNotes.ts';
import { customerPayments, customerPaymentPrint } from './customerPayments.ts';
import { customerRefunds } from './customerRefunds.ts';
import { vendorWithholdings } from './vendorWithholdings.ts';
import { withholdingCertificates } from './withholdingCertificates.ts';
import { home, partyDebts } from './home.ts';

export const messages = {
  appName,
  auth,
  sessionExpired,
  password,
  users,
  temporaryPassword,
  rejected,
  noPermission,
  retry,
  busy,
  printLoadFailed,
  sessionLoadFailed,
  openLatest,
  openLatestQuestion,
  losesInput,
  reopenForLatest,
  changedBy,
  unsavedChanges,
  date,
  documentStatus,
  sourceDocument,
  lastPrice,
  documentChecks,
  taxInvoiceVoid,
  masterPage,
  documentForm,
  documentList,
  statusFilter,
  loadingChoice,
  unknownChoice,
  masterRecords,
  search,
  help,
  helpPages,
  shortcuts,
  nav,
  reports,
  vatReport,
  receivablesAging,
  payablesAging,
  brokenPage,
  unknownPage,
  forbidden,
  companySignature,
  companySettings,
  roles,
  accountMappings,
  approvalSettings,
  accounts,
  costCenters,
  taxCodes,
  cashAccounts,
  bankReconciliations,
  customers,
  vendors,
  paymentTerms,
  items,
  fiscalPeriods,
  manualJournals,
  cashDisbursements,
  cashReceipts,
  cashTransfers,
  cashReceiptPrint,
  cashDisbursementPrint,
  officialReceipt,
  salesInvoicePrint,
  customerDepositPrint,
  invoiceHandovers,
  invoiceHandoverPrint,
  returnForm,
  voidForm,
  journalPreview,
  documentQueue,
  journalEntry,
  apBills,
  vendorDeposits,
  vendorPayments,
  vendorPaymentPrint,
  customerDeposits,
  salesInvoices,
  openingReceivables,
  openingPayables,
  creditNotes,
  customerPayments,
  customerRefunds,
  vendorWithholdings,
  withholdingCertificates,
  customerPaymentPrint,
  creditNotePrint,
  settlement,
  home,
  partyDebts,
  health,
} as const;
