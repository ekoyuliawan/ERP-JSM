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

export const vendorPaymentSearchSchema = documentSearchSchema({
  vendor_id: optionalId,
  cash_account_id: optionalId,
  date_from: dateBound,
  date_to: dateBound,
  ...listOrderFilters(['code', 'vendor', 'date', 'total'], submittedQueues),
});

export type VendorPaymentSearch = z.infer<typeof vendorPaymentSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const vendorPaymentSearchDefaults: VendorPaymentSearch = {
  page: 1,
  status: 'all',
  vendor_id: '',
  cash_account_id: '',
  date_from: '',
  date_to: '',
  search: '',
  sort: '',
  queue: '',
};

/** The Tagihan Vendor or Uang Muka Vendor a new Pembayaran Vendor is opened from, if any. */
export const newVendorPaymentSearchSchema = z.object({
  ap_bill_id: z.uuid().optional().catch(undefined),
  vendor_deposit_id: z.uuid().optional().catch(undefined),
  vendor_id: z.uuid().optional().catch(undefined),
});

export const vendorPaymentDateRange: DateRange<VendorPaymentSearch> = {
  from: 'date_from',
  to: 'date_to',
};
