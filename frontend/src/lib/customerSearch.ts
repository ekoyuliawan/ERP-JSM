import { z } from 'zod';

import type { operations } from './api/schema';

export const customerStatuses = ['all', 'active', 'inactive'] as const;

export const customerPageSize = 50;

// A hand-edited or stale URL falls back to the first page of all Customers instead of
// failing the page.
export const customerSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  status: z.enum(customerStatuses).default('all').catch('all'),
  q: z.string().trim().max(100).default('').catch(''),
});

export type CustomerSearch = z.infer<typeof customerSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const customerSearchDefaults: CustomerSearch = { page: 1, status: 'all', q: '' };

type CustomerListQuery = NonNullable<operations['listCustomers']['parameters']['query']>;

export function listQuery({ page, status, q }: CustomerSearch): CustomerListQuery {
  const query: CustomerListQuery = { page, page_size: customerPageSize };
  if (status !== 'all') {
    query.is_active = status === 'active';
  }
  if (q !== '') {
    query.search = q;
  }
  return query;
}
