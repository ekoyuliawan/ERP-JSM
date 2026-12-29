import type { z } from 'zod';

import {
  type DateRange,
  dateBound,
  documentSearchSchema,
  listOrderFilters,
} from './documentSearch';

export const openingReceivableSearchSchema = documentSearchSchema({
  date_from: dateBound,
  date_to: dateBound,
  ...listOrderFilters(['code', 'date', 'total', 'due_date'], ['', 'OPEN', 'OVERDUE', 'SUBMITTED']),
});

export type OpeningReceivableSearch = z.infer<typeof openingReceivableSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const openingReceivableSearchDefaults: OpeningReceivableSearch = {
  page: 1,
  status: 'all',
  date_from: '',
  date_to: '',
  search: '',
  sort: '',
  queue: '',
};

export const openingReceivableDateRange: DateRange<OpeningReceivableSearch> = {
  from: 'date_from',
  to: 'date_to',
};
