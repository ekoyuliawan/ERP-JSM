import type { z } from 'zod';

import { type DateRange, dateBound, documentSearchSchema } from './documentSearch';

export const manualJournalSearchSchema = documentSearchSchema({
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

export const manualJournalDateRange: DateRange<ManualJournalSearch> = {
  from: 'date_from',
  to: 'date_to',
};
