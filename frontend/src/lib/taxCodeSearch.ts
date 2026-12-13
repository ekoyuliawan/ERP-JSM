import { z } from 'zod';

import type { operations } from './api/schema';

export const taxCodeStatuses = ['all', 'active', 'inactive'] as const;

export const taxCodePageSize = 50;

// A hand-edited or stale URL falls back to the first page of all Tax Codes instead of
// failing the page.
export const taxCodeSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  status: z.enum(taxCodeStatuses).default('all').catch('all'),
});

export type TaxCodeSearch = z.infer<typeof taxCodeSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const taxCodeSearchDefaults: TaxCodeSearch = { page: 1, status: 'all' };

type TaxCodeListQuery = NonNullable<operations['listTaxCodes']['parameters']['query']>;

export function listQuery({ page, status }: TaxCodeSearch): TaxCodeListQuery {
  const query = { page, page_size: taxCodePageSize };
  return status === 'all' ? query : { ...query, is_active: status === 'active' };
}
