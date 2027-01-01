import type { QueryClient, QueryKey } from '@tanstack/react-query';

/**
 * The keys of one entity's queries. Every key starts with the entity's root, so invalidating
 * `all` reaches each of them; an entity read by a single query uses `all` as its key.
 */
function entityKeys<const Root extends string>(root: Root) {
  return {
    all: [root] as const,
    lists: [root, 'list'] as const,
    /** The answer the list gave last, whatever was asked of it. */
    lastList: [root, 'last-list'] as const,
    list: <const Search>(search: Search) => [root, 'list', search] as const,
    detail: (id: string) => [root, 'detail', id] as const,
    /** The Journal Entry Posting a document would write, as of one of its versions. */
    preview: (id: string, version: number) => [root, 'preview', id, version] as const,
    /** A document's waiting ones in the order they are checked; moves with its lists. */
    queue: (name: string) => [root, 'list', 'queue', name] as const,
    formOptions: [root, 'form-options'] as const,
    filterOptions: [root, 'filter-options'] as const,
  };
}

export const queryKeys = {
  me: entityKeys('me'),
  signInBrand: entityKeys('sign-in-brand'),
  /** What Ctrl K found for a word; nothing invalidates it, as the next search asks anew. */
  search: entityKeys('search'),
  health: entityKeys('health'),
  companySettings: entityKeys('company-settings'),
  approvalSettings: entityKeys('approval-settings'),
  accounts: entityKeys('accounts'),
  reportLines: entityKeys('report-lines'),
  accountMappings: entityKeys('account-mappings'),
  costCenters: entityKeys('cost-centers'),
  taxCodes: entityKeys('tax-codes'),
  cashAccounts: entityKeys('cash-accounts'),
  bankReconciliations: entityKeys('bank-reconciliations'),
  customers: {
    ...entityKeys('customers'),
    /** The Kredit Pelanggan of every Pelanggan, which a posted or voided payment changes. */
    credits: ['customers', 'credit'] as const,
    creditOf: (customerId: string, date: string) =>
      ['customers', 'credit', customerId, date] as const,
  },
  vendors: entityKeys('vendors'),
  apBills: {
    ...entityKeys('ap-bills'),
    /** The Uang Muka Vendor a bill can still deduct, which a posted bill or payment changes. */
    openDeposits: ['ap-bills', 'open-deposits'] as const,
    openDepositsOf: (vendorId: string) => ['ap-bills', 'open-deposits', vendorId] as const,
  },
  vendorDeposits: entityKeys('vendor-deposits'),
  vendorWithholdings: entityKeys('vendor-withholding-certificates'),
  vendorPayments: {
    ...entityKeys('vendor-payments'),
    /** The open bills of a Vendor a payment form offers to settle, by Vendor and date. */
    openBills: ['vendor-payments', 'open-bills'] as const,
    openBillsOf: (vendorId: string, date: string) =>
      ['vendor-payments', 'open-bills', vendorId, date] as const,
  },
  paymentTerms: entityKeys('payment-terms'),
  items: entityKeys('items'),
  fiscalYears: {
    ...entityKeys('fiscal-years'),
    /** Which Fiscal Period is the earliest still open, for the bar over every page. */
    open: ['fiscal-years', 'open'] as const,
    /** What is warned of before a Fiscal Period is closed. */
    closeWarnings: (periodId: string) => ['fiscal-years', 'close-warnings', periodId] as const,
  },
  roles: entityKeys('roles'),
  users: entityKeys('users'),
  manualJournals: entityKeys('manual-journals'),
  salesInvoices: {
    ...entityKeys('sales-invoices'),
    /** The Uang Muka Pelanggan an invoice can still deduct, which a posted invoice or payment changes. */
    openDeposits: ['sales-invoices', 'open-deposits'] as const,
    openDepositsOf: (customerId: string) =>
      ['sales-invoices', 'open-deposits', customerId] as const,
    /** What each Barang/Jasa was last billed to a Pelanggan at, which a posted or voided invoice changes. */
    lastPrices: ['sales-invoices', 'last-prices'] as const,
    lastPricesOf: (customerId: string) => ['sales-invoices', 'last-prices', customerId] as const,
    /** The notes for whoever posts a Diajukan one, which other invoices and periods change. */
    reviews: ['sales-invoices', 'review'] as const,
    reviewOf: (id: string, version: number) => ['sales-invoices', 'review', id, version] as const,
  },
  customerDeposits: entityKeys('customer-deposits'),
  invoiceHandovers: {
    ...entityKeys('invoice-handovers'),
    /** The form options with the invoices of one Pelanggan; '' is none. */
    formOptionsOf: (customerId: string) =>
      ['invoice-handovers', 'form-options', customerId] as const,
  },
  openingReceivables: entityKeys('opening-receivables'),
  openingPayables: entityKeys('opening-payables'),
  cashDisbursements: entityKeys('cash-disbursements'),
  cashReceipts: entityKeys('cash-receipts'),
  cashTransfers: entityKeys('cash-transfers'),
  customerPayments: {
    ...entityKeys('customer-payments'),
    /** The open invoices of a Pelanggan a payment form offers to settle, by Pelanggan and date. */
    openInvoices: ['customer-payments', 'open-invoices'] as const,
    openInvoicesOf: (customerId: string, date: string) =>
      ['customer-payments', 'open-invoices', customerId, date] as const,
  },
  customerRefunds: entityKeys('customer-refunds'),
  creditNotes: {
    ...entityKeys('credit-notes'),
    /** The lines of a Faktur Penjualan a Nota Kredit form offers to cancel, by invoice. */
    invoiceLines: ['credit-notes', 'invoice-lines'] as const,
    invoiceLinesOf: (salesInvoiceId: string) =>
      ['credit-notes', 'invoice-lines', salesInvoiceId] as const,
  },
  withholdingCertificates: {
    ...entityKeys('withholding-certificates'),
    /** The Bukti Potong belum diterima report, by the date its ages are counted to. */
    unreceivedAsOf: (asOf: string) => ['withholding-certificates', 'unreceived', asOf] as const,
  },
  generalLedger: entityKeys('general-ledger'),
  trialBalance: entityKeys('trial-balance'),
  profitAndLoss: entityKeys('profit-and-loss'),
  balanceSheet: entityKeys('balance-sheet'),
  cashFlow: entityKeys('cash-flow'),
  vatReport: entityKeys('vat-report'),
  receivablesAging: entityKeys('receivables-aging'),
  payablesAging: entityKeys('payables-aging'),
};

export type Entity = keyof typeof queryKeys;

const {
  accountMappings,
  apBills,
  bankReconciliations,
  cashAccounts,
  cashDisbursements,
  cashReceipts,
  cashTransfers,
  creditNotes,
  customerDeposits,
  customerPayments,
  customerRefunds,
  customers,
  invoiceHandovers,
  items,
  manualJournals,
  me,
  salesInvoices,
  openingReceivables,
  openingPayables,
  generalLedger,
  trialBalance,
  profitAndLoss,
  balanceSheet,
  cashFlow,
  vatReport,
  receivablesAging,
  payablesAging,
  fiscalYears,
  withholdingCertificates,
  roles,
  vendorDeposits,
  vendorPayments,
  vendorWithholdings,
  vendors,
} = queryKeys;

/**
 * Where else a saved record of an entity is offered for choosing: the form choices and list
 * filters of the documents and records that refer to it, and what else is derived from it. guardrails/offered-in.test.ts checks it
 * against the options schemas in api/openapi.yaml.
 */
const offeredIn: Partial<Record<Entity, readonly QueryKey[]>> = {
  accounts: [
    manualJournals.formOptions,
    cashDisbursements.formOptions,
    cashReceipts.formOptions,
    cashTransfers.formOptions,
    apBills.formOptions,
    vendorPayments.formOptions,
    items.formOptions,
    cashAccounts.formOptions,
    generalLedger.filterOptions,
    // Each Account Mapping offers the Accounts it may point to.
    accountMappings.all,
  ],
  costCenters: [
    // Whether the company uses Pusat Biaya comes with the signed-in User.
    me.all,
    manualJournals.formOptions,
    cashDisbursements.formOptions,
    cashReceipts.formOptions,
    cashTransfers.formOptions,
    salesInvoices.formOptions,
    apBills.formOptions,
    vendorPayments.formOptions,
    generalLedger.filterOptions,
  ],
  taxCodes: [
    items.formOptions,
    salesInvoices.formOptions,
    customerDeposits.formOptions,
    apBills.formOptions,
    vendorDeposits.formOptions,
  ],
  // A Cash Account takes an Account off the Account Mappings' candidates, and is offered for a
  // Bank Reconciliation, as a choice of Kas Keluar or Kas Masuk, and as a filter of each's list.
  cashAccounts: [
    accountMappings.all,
    apBills.formOptions,
    bankReconciliations.formOptions,
    cashDisbursements.formOptions,
    cashDisbursements.filterOptions,
    cashReceipts.formOptions,
    cashReceipts.filterOptions,
    cashTransfers.formOptions,
    cashTransfers.filterOptions,
    customerPayments.formOptions,
    customerPayments.filterOptions,
    customerRefunds.formOptions,
    customerRefunds.filterOptions,
    vendorPayments.formOptions,
    vendorPayments.filterOptions,
  ],
  // A mapped Account is no longer offered to a Cash Account.
  accountMappings: [cashAccounts.formOptions, apBills.formOptions],
  customers: [
    salesInvoices.formOptions,
    salesInvoices.filterOptions,
    customerDeposits.formOptions,
    customerDeposits.filterOptions,
    invoiceHandovers.formOptions,
    invoiceHandovers.filterOptions,
    openingReceivables.formOptions,
    customerPayments.formOptions,
    customerPayments.filterOptions,
    customerRefunds.formOptions,
    customerRefunds.filterOptions,
    // A Nota Kredit form offers each posted invoice that still owes, with its Pelanggan.
    creditNotes.formOptions,
    creditNotes.filterOptions,
    withholdingCertificates.all,
  ],
  // A Customer or Vendor takes a Payment Term from its form options and its list names it; an
  // invoice form shows the Net days.
  paymentTerms: [
    customers.formOptions,
    customers.all,
    salesInvoices.formOptions,
    customerDeposits.formOptions,
    vendors.formOptions,
    vendors.all,
    apBills.formOptions,
    vendorDeposits.formOptions,
  ],
  vendors: [
    openingPayables.formOptions,
    apBills.formOptions,
    apBills.filterOptions,
    vendorDeposits.formOptions,
    vendorDeposits.filterOptions,
    vendorPayments.formOptions,
    vendorPayments.filterOptions,
  ],
  items: [salesInvoices.formOptions],
  // A Uang Muka saved, posted or voided changes what a Tanda Terima form offers.
  customerDeposits: [invoiceHandovers.formOptions],
  // A Role counts the Users who hold it, and the User changed may be the one signed in.
  users: [roles.all, me.all],
  // A Faktur Penjualan saved, posted or voided changes which invoices a Nota Kredit may cancel.
  salesInvoices: [creditNotes.formOptions, creditNotes.invoiceLines, invoiceHandovers.formOptions],
};

/**
 * What a change to the ledger can make out of date: the reports; the Account Mappings, which
 * lock once their Account has Journal Entry lines (ADR 0013); the Cash Account list, with its
 * balances; and the Fiscal Years, so a close
 * refused for documents still waiting to be posted is retried against the current periods.
 */
const ledgerReaders: readonly QueryKey[] = [
  generalLedger.lists,
  trialBalance.lists,
  profitAndLoss.lists,
  balanceSheet.lists,
  cashFlow.lists,
  vatReport.lists,
  // Umur Piutang reads the invoices and payments the ledger holds as they stood on its date.
  receivablesAging.lists,
  // ...and Umur Utang the bills and payments.
  payablesAging.lists,
  // Each list of invoices or bills shows what is left of them.
  salesInvoices.lists,
  customerDeposits.lists,
  // A posted Faktur Penjualan or Uang Muka may be handed over, and a voided one reads Batal on its Tanda Terima.
  invoiceHandovers.all,
  apBills.lists,
  vendorDeposits.lists,
  accountMappings.all,
  fiscalYears.all,
  // Each Cash Account shows the balance today of its Account.
  cashAccounts.lists,
  // A Draft of a Bank Reconciliation lists the lines of the ledger up to its statement date.
  bankReconciliations.all,
  // A posted or voided invoice or payment changes which invoices are open to settle.
  customerPayments.openInvoices,
  // ...and which Uang Muka Vendor a Tagihan Vendor can still deduct.
  apBills.openDeposits,
  // ...and which Uang Muka Pelanggan a Faktur Penjualan can.
  salesInvoices.openDeposits,
  // ...and what was last billed, and what a Diajukan one is compared with.
  salesInvoices.lastPrices,
  salesInvoices.reviews,
  // ...and which bills are open to pay, and which Vendors are still owed.
  vendorPayments.openBills,
  vendorPayments.formOptions,
  // ...and which invoices, and which of their lines, a Nota Kredit may still cancel.
  creditNotes.formOptions,
  creditNotes.invoiceLines,
  // A posted payment makes Kredit Pelanggan of its overpayment or draws it, and a void gives it back.
  customers.credits,
  // Posting a Penerimaan Pelanggan with PPh 23 makes Bukti Potong, and voiding one removes them.
  withholdingCertificates.all,
  // A posted or voided Tagihan Vendor with PPh 23 enters or leaves Bukti Potong Vendor.
  vendorWithholdings.all,
];

async function invalidateAll(queryClient: QueryClient, keys: readonly QueryKey[]) {
  await Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

/**
 * A record of `entity` changed, or a change to it failed and the screen may be out of date:
 * reload its queries and every choice offering it.
 */
export async function invalidateEntity(queryClient: QueryClient, entity: Entity) {
  await invalidateAll(queryClient, [queryKeys[entity].all, ...(offeredIn[entity] ?? [])]);
}

/** Something was posted to or reversed in the ledger: reload whatever reads it. */
export async function invalidateLedger(queryClient: QueryClient) {
  await invalidateAll(queryClient, ledgerReaders);
}
