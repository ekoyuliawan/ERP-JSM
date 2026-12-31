import { z } from 'zod';

import type { operations } from './api/schema';

// The URL search of a master list (Pusat Biaya, Kode Pajak, Pelanggan, Vendor, Barang & Jasa): a page,
// a status filter, for some a text search, and what the rows are sorted by. A hand-edited or stale
// URL falls back to the first page of everything instead of failing the page.

export const recordStatuses = ['all', 'active', 'inactive'] as const;
export type RecordStatus = (typeof recordStatuses)[number];

export const recordPageSize = 50;

/** What a list is sorted by, either way; empty is its own order. */
const sortedBy = (keys: readonly string[]) =>
  z
    .string()
    .refine((sort) => sort === '' || keys.some((key) => sort === key || sort === `-${key}`))
    .default('')
    .catch('');

const text = z.string().trim().max(100).default('').catch('');

export const statusSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  status: z.enum(recordStatuses).default('all').catch('all'),
  sort: sortedBy(['code', 'name']),
});

export const statusAndTextSearchSchema = statusSearchSchema.extend({ q: text });

/** Of a master without a code of its own, which sorts by its name alone. */
export const namedStatusSearchSchema = statusSearchSchema.extend({ sort: sortedBy(['name']) });
export const namedStatusAndTextSearchSchema = namedStatusSearchSchema.extend({ q: text });

export type StatusSearch = z.infer<typeof statusSearchSchema>;
export type StatusAndTextSearch = z.infer<typeof statusAndTextSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const statusSearchDefaults: StatusSearch = { page: 1, status: 'all', sort: '' };
export const statusAndTextSearchDefaults: StatusAndTextSearch = { ...statusSearchDefaults, q: '' };

type ListQuery<Operation extends keyof operations> = NonNullable<
  operations[Operation]['parameters']['query']
>;

/** Fits the query of every master list: each ignores what it does not filter on. */
type RecordListQuery = ListQuery<'listCostCenters'> &
  ListQuery<'listTaxCodes'> &
  ListQuery<'listCashAccounts'> &
  ListQuery<'listCustomers'> &
  ListQuery<'listVendors'> &
  ListQuery<'listPaymentTerms'> &
  ListQuery<'listItems'>;

/** The list query of a search, with no is_active for all statuses and no search when blank. */
export function recordListQuery(search: StatusSearch | StatusAndTextSearch): RecordListQuery {
  const query: RecordListQuery = { page: search.page, page_size: recordPageSize };
  if (search.status !== 'all') {
    query.is_active = search.status === 'active';
  }
  if (search.sort !== '') {
    query.sort = search.sort;
  }
  if ('q' in search && search.q !== '') {
    query.search = search.q;
  }
  return query;
}
