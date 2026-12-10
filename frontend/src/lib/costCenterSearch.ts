import { z } from 'zod';

import type { operations } from './api/schema';

export const costCenterStatuses = ['all', 'active', 'inactive'] as const;
export type CostCenterStatus = (typeof costCenterStatuses)[number];

export const costCenterPageSize = 50;

// A hand-edited or stale URL falls back to the first page of all Cost Centers instead of
// failing the page.
export const costCenterSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  status: z.enum(costCenterStatuses).default('all').catch('all'),
});

export type CostCenterSearch = z.infer<typeof costCenterSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const costCenterSearchDefaults: CostCenterSearch = { page: 1, status: 'all' };

type CostCenterListQuery = NonNullable<operations['listCostCenters']['parameters']['query']>;

export function listQuery({ page, status }: CostCenterSearch): CostCenterListQuery {
  const query = { page, page_size: costCenterPageSize };
  return status === 'all' ? query : { ...query, is_active: status === 'active' };
}
