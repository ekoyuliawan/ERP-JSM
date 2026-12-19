import { z } from 'zod';

import { type DateRange, dateBound, documentSearchSchema } from './documentSearch';

export const cashDisbursementSearchSchema = documentSearchSchema({
  cash_account_id: z
    .union([z.uuid(), z.literal('')])
    .default('')
    .catch(''),
  date_from: dateBound,
  date_to: dateBound,
});

export type CashDisbursementSearch = z.infer<typeof cashDisbursementSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const cashDisbursementSearchDefaults: CashDisbursementSearch = {
  page: 1,
  status: 'all',
  cash_account_id: '',
  date_from: '',
  date_to: '',
};

export const cashDisbursementDateRange: DateRange<CashDisbursementSearch> = {
  from: 'date_from',
  to: 'date_to',
};
