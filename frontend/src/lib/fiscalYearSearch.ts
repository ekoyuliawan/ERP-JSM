import { z } from 'zod';

import type { operations } from './api/schema';

/** Each Fiscal Year shows its twelve periods, so a page holds fewer years than rows elsewhere. */
export const fiscalYearPageSize = 10;

// A hand-edited or stale URL falls back to the first page instead of failing the page.
export const fiscalYearSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
});

export type FiscalYearSearch = z.infer<typeof fiscalYearSearchSchema>;

/** Left out of the URL, so a plain link and the first page look the same. */
export const fiscalYearSearchDefaults: FiscalYearSearch = { page: 1 };

type FiscalYearListQuery = NonNullable<operations['listFiscalYears']['parameters']['query']>;

export function listQuery({ page }: FiscalYearSearch): FiscalYearListQuery {
  return { page, page_size: fiscalYearPageSize };
}
