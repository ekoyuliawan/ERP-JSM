// Proves that saving a master record reloads every form choice and list filter that offers it.
// The offers are read from api/openapi.yaml: each options schema refers to the master records it
// offers, and invalidateEntity for the owner of each must reach that schema's query. A new
// options schema, or a new master ref inside one, fails here until the tables below place it.
import { readFileSync } from 'node:fs';

import { QueryClient, type QueryKey } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';

import { type Entity, invalidateEntity, queryKeys } from '../src/lib/queryKeys.ts';

const openapi = z
  .object({ components: z.object({ schemas: z.record(z.string(), z.unknown()) }) })
  .parse(parse(readFileSync(new URL('../../api/openapi.yaml', import.meta.url), 'utf8')));
const schemas = openapi.components.schemas;

/**
 * The schemas that offer master records for choosing, by the queries that read each. A schema
 * shared by more than one document kind (CashMovement*, between Kas Keluar and Kas Masuk) names
 * every query it is cached under.
 */
const offeringQueries: Record<string, readonly QueryKey[]> = {
  ItemFormOptions: [queryKeys.items.formOptions],
  CustomerFormOptions: [queryKeys.customers.formOptions],
  VendorFormOptions: [queryKeys.vendors.formOptions],
  APBillFormOptions: [queryKeys.apBills.formOptions],
  // A Uang Muka Vendor list is filtered by the same choices as the Tagihan Vendor list.
  APBillFilterOptions: [queryKeys.apBills.filterOptions, queryKeys.vendorDeposits.filterOptions],
  VendorDepositFormOptions: [queryKeys.vendorDeposits.formOptions],
  VendorPaymentFormOptions: [queryKeys.vendorPayments.formOptions],
  VendorPaymentFilterOptions: [queryKeys.vendorPayments.filterOptions],
  CashAccountFormOptions: [queryKeys.cashAccounts.formOptions],
  BankReconciliationFormOptions: [queryKeys.bankReconciliations.formOptions],
  ManualJournalFormOptions: [queryKeys.manualJournals.formOptions],
  SalesInvoiceFormOptions: [queryKeys.salesInvoices.formOptions],
  // A Uang Muka Pelanggan list is filtered by the same choices as the Faktur Penjualan list.
  SalesInvoiceFilterOptions: [
    queryKeys.salesInvoices.filterOptions,
    queryKeys.customerDeposits.filterOptions,
  ],
  CustomerDepositFormOptions: [queryKeys.customerDeposits.formOptions],
  InvoiceHandoverFormOptions: [queryKeys.invoiceHandovers.formOptions],
  InvoiceHandoverFilterOptions: [queryKeys.invoiceHandovers.filterOptions],
  OpeningReceivableFormOptions: [queryKeys.openingReceivables.formOptions],
  OpeningPayableFormOptions: [queryKeys.openingPayables.formOptions],
  CustomerPaymentFormOptions: [queryKeys.customerPayments.formOptions],
  CustomerPaymentFilterOptions: [queryKeys.customerPayments.filterOptions],
  CustomerRefundFormOptions: [queryKeys.customerRefunds.formOptions],
  CustomerRefundFilterOptions: [queryKeys.customerRefunds.filterOptions],
  CreditNoteFilterOptions: [queryKeys.creditNotes.filterOptions],
  CreditNoteFormOptions: [queryKeys.creditNotes.formOptions],
  WithholdingCertificateFilterOptions: [queryKeys.withholdingCertificates.filterOptions],
  CashMovementFormOptions: [
    queryKeys.cashDisbursements.formOptions,
    queryKeys.cashReceipts.formOptions,
  ],
  CashMovementFilterOptions: [
    queryKeys.cashDisbursements.filterOptions,
    queryKeys.cashReceipts.filterOptions,
    queryKeys.cashTransfers.filterOptions,
  ],
  CashTransferFormOptions: [queryKeys.cashTransfers.formOptions],
  GeneralLedgerOptions: [queryKeys.generalLedger.filterOptions],
  // Each Account Mapping offers its candidate Accounts.
  AccountMapping: [queryKeys.accountMappings.all],
};

/** The entity whose saved records each ref describes. */
const refOwners: Record<string, Entity | Entity[]> = {
  AccountRef: 'accounts',
  CostCenterRef: 'costCenters',
  TaxCodeRef: 'taxCodes',
  InvoiceTaxCode: 'taxCodes',
  CashAccountRef: 'cashAccounts',
  CustomerRef: 'customers',
  VendorRef: 'vendors',
  BillableVendor: 'vendors',
  CashMovementCashAccount: 'cashAccounts',
  PaymentTermRef: 'paymentTerms',
  InvoiceCustomer: 'customers',
  InvoiceItem: 'items',
  // A Nota Kredit form offers the posted Faktur Penjualan that still owe.
  CancellableInvoice: 'salesInvoices',
  // A Tanda Terima form offers the posted Faktur Penjualan, and Uang Muka, of the Pelanggan.
  InvoiceHandoverInvoice: ['salesInvoices', 'customerDeposits'],
};

/** Refs inside options schemas that are values, not saved master records. */
const notMasters = new Set(['Currency', 'AccountMappingCode']);

/** Choice schemas whose name does not end in `Options`. */
const namedOfferings = new Set(['AccountMapping']);

function isOffering(schema: string): boolean {
  return schema.endsWith('Options') || namedOfferings.has(schema);
}

/** Every schema `node` refers to, anywhere below it; refs are not followed into their targets. */
function refsIn(node: unknown): string[] {
  if (typeof node !== 'object' || node === null) return [];
  const own =
    '$ref' in node && typeof node.$ref === 'string' ? [node.$ref.split('/').at(-1) ?? ''] : [];
  return [...own, ...Object.values(node).flatMap(refsIn)];
}

async function reaches(entity: Entity, queryKey: QueryKey): Promise<boolean> {
  const queryClient = new QueryClient();
  queryClient.setQueryData(queryKey, {});
  await invalidateEntity(queryClient, entity);
  const invalidated = queryClient.getQueryState(queryKey)?.isInvalidated ?? false;
  queryClient.clear();
  return invalidated;
}

it('setiap schema pilihan di OpenAPI punya query di peta', () => {
  const unmapped = Object.keys(schemas).filter(
    (name) => isOffering(name) && !(name in offeringQueries),
  );
  const stale = Object.keys(offeringQueries).filter((name) => !(name in schemas));
  expect({ unmapped, stale }).toEqual({ unmapped: [], stale: [] });
});

// refsIn does not follow refs, so a value schema holding a master ref would hide it.
it('tabel ref cocok dengan OpenAPI', () => {
  const stale = [...Object.keys(refOwners), ...notMasters].filter((name) => !(name in schemas));
  const hiding = [...notMasters].filter((name) => refsIn(schemas[name]).length > 0);
  expect({ stale, hiding }).toEqual({ stale: [], hiding: [] });
});

it('setiap ref di schema pilihan dikenal pemiliknya', () => {
  const unknown = Object.keys(offeringQueries).flatMap((name) =>
    refsIn(schemas[name])
      .filter((ref) => !notMasters.has(ref) && !(ref in refOwners))
      .map((ref) => `${name} → ${ref}`),
  );
  expect(unknown).toEqual([]);
});

it('menyimpan master membatalkan setiap pilihan yang menawarkannya', async () => {
  const offers = Object.entries(offeringQueries).flatMap(([name, offered]) =>
    [...new Set(refsIn(schemas[name]).flatMap((ref) => refOwners[ref] ?? []))].flatMap((entity) =>
      offered.map((queryKey) => ({ name, queryKey, entity })),
    ),
  );
  const missed: string[] = [];
  for (const { name, queryKey, entity } of offers) {
    if (!(await reaches(entity, queryKey))) missed.push(`${entity} → ${name}`);
  }
  const offering = new Set(offers.map(({ name }) => name));
  expect(Object.keys(offeringQueries).filter((name) => !offering.has(name))).toEqual([]);
  expect(missed).toEqual([]);
});
