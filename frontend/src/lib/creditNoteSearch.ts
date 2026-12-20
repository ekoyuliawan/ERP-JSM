import type { z } from 'zod';

import { type DateRange, dateBound, documentSearchSchema } from './documentSearch';

export const creditNoteSearchSchema = documentSearchSchema({
  date_from: dateBound,
  date_to: dateBound,
});

export type CreditNoteSearch = z.infer<typeof creditNoteSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const creditNoteSearchDefaults: CreditNoteSearch = {
  page: 1,
  status: 'all',
  date_from: '',
  date_to: '',
};

export const creditNoteDateRange: DateRange<CreditNoteSearch> = {
  from: 'date_from',
  to: 'date_to',
};
