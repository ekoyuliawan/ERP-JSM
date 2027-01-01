import { z } from 'zod';

import { addDays } from './dates';
import {
  type DateRange,
  dateBound,
  documentSearchSchema,
  listOrderFilters,
  submittedQueues,
} from './documentSearch';

export const manualJournalSearchSchema = documentSearchSchema({
  date_from: dateBound,
  date_to: dateBound,
  ...listOrderFilters(['code', 'date', 'total'], [...submittedQueues, 'UNREVERSED']),
});

export type ManualJournalSearch = z.infer<typeof manualJournalSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const manualJournalSearchDefaults: ManualJournalSearch = {
  page: 1,
  status: 'all',
  date_from: '',
  date_to: '',
  search: '',
  sort: '',
  queue: '',
};

export const manualJournalDateRange: DateRange<ManualJournalSearch> = {
  from: 'date_from',
  to: 'date_to',
};

/**
 * What the form of a new Jurnal Umum may be opened with: the journal it copies, as that one's page
 * links to it. A value that is no id is left out, so the form opens empty instead of failing.
 */
export const newManualJournalSearchSchema = z.object({
  copy_of: z.uuid().optional().catch(undefined),
});

/**
 * The queue Belum dibalik of the journals dated before `day`. Beranda and the Tutup dialog count it
 * and open it, so what is counted is what is listed.
 */
export function unreversedBefore(day: string) {
  return { queue: 'UNREVERSED', date_to: addDays(day, -1) } as const;
}
