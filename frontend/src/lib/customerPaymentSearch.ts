import { z } from 'zod';

import {
  type DateRange,
  dateBound,
  documentSearchSchema,
  listOrderFilters,
  submittedQueues,
} from './documentSearch';

const optionalId = z
  .union([z.uuid(), z.literal('')])
  .default('')
  .catch('');

export const customerPaymentSearchSchema = documentSearchSchema({
  customer_id: optionalId,
  cash_account_id: optionalId,
  date_from: dateBound,
  date_to: dateBound,
  ...listOrderFilters(['code', 'customer', 'date', 'total'], submittedQueues),
});

export type CustomerPaymentSearch = z.infer<typeof customerPaymentSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const customerPaymentSearchDefaults: CustomerPaymentSearch = {
  page: 1,
  status: 'all',
  customer_id: '',
  cash_account_id: '',
  date_from: '',
  date_to: '',
  search: '',
  sort: '',
  queue: '',
};

/** The Faktur Penjualan or Uang Muka Pelanggan a new Penerimaan is opened from, if any. */
export const newCustomerPaymentSearchSchema = z.object({
  sales_invoice_id: z.uuid().optional().catch(undefined),
  customer_deposit_id: z.uuid().optional().catch(undefined),
  customer_id: z.uuid().optional().catch(undefined),
});

export const customerPaymentDateRange: DateRange<CustomerPaymentSearch> = {
  from: 'date_from',
  to: 'date_to',
};
