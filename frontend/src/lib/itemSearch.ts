import { z } from 'zod';

import type { operations } from './api/schema';

export const itemStatuses = ['all', 'active', 'inactive'] as const;

export const itemPageSize = 50;

// A hand-edited or stale URL falls back to the first page of all Items instead of failing
// the page.
export const itemSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  status: z.enum(itemStatuses).default('all').catch('all'),
  q: z.string().trim().max(100).default('').catch(''),
});

export type ItemSearch = z.infer<typeof itemSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const itemSearchDefaults: ItemSearch = { page: 1, status: 'all', q: '' };

type ItemListQuery = NonNullable<operations['listItems']['parameters']['query']>;

export function listQuery({ page, status, q }: ItemSearch): ItemListQuery {
  const query: ItemListQuery = { page, page_size: itemPageSize };
  if (status !== 'all') {
    query.is_active = status === 'active';
  }
  if (q !== '') {
    query.search = q;
  }
  return query;
}
