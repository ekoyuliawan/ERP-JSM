import { z } from 'zod';

import type { ManualJournalStatus } from './api/client';
import type { operations } from './api/schema';

export const manualJournalStatuses = [
  'DRAFT',
  'SUBMITTED',
  'POSTED',
  'VOIDED',
] as const satisfies readonly ManualJournalStatus[];

export const manualJournalPageSize = 50;

// An empty date means no bound. A hand-edited or stale URL falls back to the first page of
// every Manual Journal instead of failing the page.
const dateBound = z
  .union([z.iso.date(), z.literal('')])
  .default('')
  .catch('');

export const manualJournalSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  status: z
    .enum(['all', ...manualJournalStatuses])
    .default('all')
    .catch('all'),
  date_from: dateBound,
  date_to: dateBound,
});

export type ManualJournalSearch = z.infer<typeof manualJournalSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const manualJournalSearchDefaults: ManualJournalSearch = {
  page: 1,
  status: 'all',
  date_from: '',
  date_to: '',
};

type ManualJournalListQuery = NonNullable<operations['listManualJournals']['parameters']['query']>;

export function listQuery({ page, status, date_from, date_to }: ManualJournalSearch) {
  const query: ManualJournalListQuery = { page, page_size: manualJournalPageSize };
  if (status !== 'all') {
    query.status = status;
  }
  if (date_from !== '') {
    query.date_from = date_from;
  }
  if (date_to !== '') {
    query.date_to = date_to;
  }
  return query;
}
