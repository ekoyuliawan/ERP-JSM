import type { QueryClient, QueryKey } from '@tanstack/react-query';

/**
 * The keys of one entity's queries. Every key starts with the entity's root, so invalidating
 * `all` reaches each of them; an entity read by a single query uses `all` as its key.
 */
function entityKeys<const Root extends string>(root: Root) {
  return {
    all: [root] as const,
    lists: [root, 'list'] as const,
    list: <const Search>(search: Search) => [root, 'list', search] as const,
    detail: (id: string) => [root, 'detail', id] as const,
    formOptions: [root, 'form-options'] as const,
    filterOptions: [root, 'filter-options'] as const,
  };
}

export const queryKeys = {
  me: entityKeys('me'),
  health: entityKeys('health'),
  companySettings: entityKeys('company-settings'),
  accounts: entityKeys('accounts'),
  reportLines: entityKeys('report-lines'),
  accountMappings: entityKeys('account-mappings'),
  costCenters: entityKeys('cost-centers'),
  taxCodes: entityKeys('tax-codes'),
  customers: entityKeys('customers'),
  items: entityKeys('items'),
  fiscalYears: entityKeys('fiscal-years'),
  manualJournals: entityKeys('manual-journals'),
  salesInvoices: entityKeys('sales-invoices'),
  generalLedger: entityKeys('general-ledger'),
  trialBalance: entityKeys('trial-balance'),
  profitAndLoss: entityKeys('profit-and-loss'),
  balanceSheet: entityKeys('balance-sheet'),
};

export type Entity = keyof typeof queryKeys;

const { items, manualJournals, salesInvoices, generalLedger } = queryKeys;

/**
 * Where else a saved record of an entity is offered for choosing: the form choices and list
 * filters of the documents and records that refer to it.
 */
const offeredIn: Partial<Record<Entity, readonly QueryKey[]>> = {
  accounts: [manualJournals.formOptions, items.formOptions, generalLedger.filterOptions],
  costCenters: [manualJournals.formOptions, salesInvoices.formOptions, generalLedger.filterOptions],
  taxCodes: [items.formOptions, salesInvoices.formOptions],
  customers: [salesInvoices.formOptions, salesInvoices.filterOptions],
  items: [salesInvoices.formOptions],
};

/** What reads the ledger: the reports and the Fiscal Periods whose pending documents it moves. */
const ledgerReaders: readonly QueryKey[] = [
  generalLedger.lists,
  queryKeys.trialBalance.lists,
  queryKeys.profitAndLoss.lists,
  queryKeys.balanceSheet.lists,
  queryKeys.fiscalYears.all,
];

async function invalidateAll(queryClient: QueryClient, keys: readonly QueryKey[]) {
  await Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

/** A record of `entity` was saved (or a save failed): reload it and every choice offering it. */
export async function invalidateSaved(queryClient: QueryClient, entity: Entity) {
  await invalidateAll(queryClient, [queryKeys[entity].all, ...(offeredIn[entity] ?? [])]);
}

/** Something was posted to or reversed in the ledger: reload whatever reads it. */
export async function invalidateLedger(queryClient: QueryClient) {
  await invalidateAll(queryClient, ledgerReaders);
}
