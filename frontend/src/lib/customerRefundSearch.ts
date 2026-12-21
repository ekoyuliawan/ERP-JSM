import {
  type CustomerPaymentSearch,
  customerPaymentDateRange,
  customerPaymentSearchDefaults,
  customerPaymentSearchSchema,
} from './customerPaymentSearch';

/** A Pengembalian Dana list narrows by what a Penerimaan Pelanggan list does: Pelanggan, rekening and dates. */
export const customerRefundSearchSchema = customerPaymentSearchSchema;

export type CustomerRefundSearch = CustomerPaymentSearch;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const customerRefundSearchDefaults = customerPaymentSearchDefaults;

export const customerRefundDateRange = customerPaymentDateRange;
