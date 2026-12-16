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

/** The schemas that offer master records for choosing, by the query that reads each. */
const offeringQueries: Record<string, QueryKey> = {
  ItemFormOptions: queryKeys.items.formOptions,
  ManualJournalFormOptions: queryKeys.manualJournals.formOptions,
  SalesInvoiceFormOptions: queryKeys.salesInvoices.formOptions,
  SalesInvoiceFilterOptions: queryKeys.salesInvoices.filterOptions,
  GeneralLedgerOptions: queryKeys.generalLedger.filterOptions,
  // Each Account Mapping offers its candidate Accounts.
  AccountMapping: queryKeys.accountMappings.all,
};

/** The entity whose saved records each ref describes. */
const refOwners: Record<string, Entity> = {
  AccountRef: 'accounts',
  CostCenterRef: 'costCenters',
  TaxCodeRef: 'taxCodes',
  InvoiceTaxCode: 'taxCodes',
  CustomerRef: 'customers',
  InvoiceCustomer: 'customers',
  InvoiceItem: 'items',
};

/** Refs inside options schemas that are values, not saved master records. */
const notMasters = new Set(['Currency', 'AccountMappingCode']);

function isOffering(schema: string): boolean {
  return schema.endsWith('Options') || schema === 'AccountMapping';
}

/** Every schema `node` refers to: in its properties, array items, or allOf. */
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
  return queryClient.getQueryState(queryKey)?.isInvalidated ?? false;
}

it('setiap schema pilihan di OpenAPI punya query di peta', () => {
  const unmapped = Object.keys(schemas).filter(
    (name) => isOffering(name) && !(name in offeringQueries),
  );
  const stale = Object.keys(offeringQueries).filter((name) => !(name in schemas));
  expect({ unmapped, stale }).toEqual({ unmapped: [], stale: [] });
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
  const offers = Object.entries(offeringQueries).flatMap(([name, queryKey]) =>
    [...new Set(refsIn(schemas[name]).flatMap((ref) => refOwners[ref] ?? []))].map((entity) => ({
      name,
      queryKey,
      entity,
    })),
  );
  const missed: string[] = [];
  for (const { name, queryKey, entity } of offers) {
    if (!(await reaches(entity, queryKey))) missed.push(`${entity} → ${name}`);
  }
  expect(offers.length).toBeGreaterThan(0);
  expect(missed).toEqual([]);
});
