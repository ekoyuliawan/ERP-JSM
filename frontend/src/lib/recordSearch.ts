import { z } from 'zod';

// The URL search of a master list (Pusat Biaya, Kode Pajak, Pelanggan, Barang & Jasa): a page,
// a status filter, and for some a text search. A hand-edited or stale URL falls back to the
// first page of everything instead of failing the page.

export const recordStatuses = ['all', 'active', 'inactive'] as const;
export type RecordStatus = (typeof recordStatuses)[number];

export const recordPageSize = 50;

export const statusSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  status: z.enum(recordStatuses).default('all').catch('all'),
});

export const textSearchSchema = statusSearchSchema.extend({
  q: z.string().trim().max(100).default('').catch(''),
});

export type StatusSearch = z.infer<typeof statusSearchSchema>;
export type TextSearch = z.infer<typeof textSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const statusSearchDefaults: StatusSearch = { page: 1, status: 'all' };
export const textSearchDefaults: TextSearch = { ...statusSearchDefaults, q: '' };

interface RecordListQuery {
  page: number;
  page_size: number;
  is_active?: boolean;
  search?: string;
}

/** The list query of a search, with no is_active for all statuses and no search when blank. */
export function recordListQuery(search: StatusSearch | TextSearch): RecordListQuery {
  const query: RecordListQuery = { page: search.page, page_size: recordPageSize };
  if (search.status !== 'all') {
    query.is_active = search.status === 'active';
  }
  if ('q' in search && search.q !== '') {
    query.search = search.q;
  }
  return query;
}
