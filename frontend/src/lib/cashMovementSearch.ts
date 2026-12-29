import { z } from 'zod';

import {
  type DateRange,
  dateBound,
  documentSearchSchema,
  listOrderFilters,
  submittedQueues,
} from './documentSearch';

const filters = {
  cash_account_id: z
    .union([z.uuid(), z.literal('')])
    .default('')
    .catch(''),
  date_from: dateBound,
  date_to: dateBound,
};

/** The search of the Kas Keluar and Kas Masuk lists, which filter alike. */
export const cashMovementSearchSchema = documentSearchSchema({
  ...filters,
  ...listOrderFilters(['code', 'counterparty', 'date', 'total'], submittedQueues),
});

/** That of Transfer Kas/Bank, which has no one party to sort by. */
export const cashTransferSearchSchema = documentSearchSchema({
  ...filters,
  ...listOrderFilters(['code', 'date', 'total'], submittedQueues),
});

export type CashMovementSearch = z.infer<typeof cashMovementSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const cashMovementSearchDefaults: CashMovementSearch = {
  page: 1,
  status: 'all',
  cash_account_id: '',
  date_from: '',
  date_to: '',
  search: '',
  sort: '',
  queue: '',
};

export const cashMovementDateRange: DateRange<CashMovementSearch> = {
  from: 'date_from',
  to: 'date_to',
};
