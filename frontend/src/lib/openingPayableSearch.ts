import type { z } from 'zod';

import {
  type DateRange,
  dateBound,
  documentSearchSchema,
  listOrderFilters,
  submittedQueues,
} from './documentSearch';

export const openingPayableSearchSchema = documentSearchSchema({
  date_from: dateBound,
  date_to: dateBound,
  ...listOrderFilters(['code', 'date', 'total'], submittedQueues),
});

export type OpeningPayableSearch = z.infer<typeof openingPayableSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const openingPayableSearchDefaults: OpeningPayableSearch = {
  page: 1,
  status: 'all',
  date_from: '',
  date_to: '',
  search: '',
  sort: '',
  queue: '',
};

export const openingPayableDateRange: DateRange<OpeningPayableSearch> = {
  from: 'date_from',
  to: 'date_to',
};
