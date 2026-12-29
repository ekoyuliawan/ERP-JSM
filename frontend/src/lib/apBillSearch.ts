import { z } from 'zod';

import {
  type DateRange,
  dateBound,
  documentSearchSchema,
  listOrderFilters,
  optionalId,
} from './documentSearch';
import { settlementSearchParam } from './settlementSearch';
import { taxInvoiceSearchParam } from './taxInvoiceForm';

export const apBillSearchSchema = documentSearchSchema({
  vendor_id: optionalId,
  posting_date_from: dateBound,
  posting_date_to: dateBound,
  due_date_from: dateBound,
  due_date_to: dateBound,
  tax_invoice_recorded: taxInvoiceSearchParam,
  settlement_status: settlementSearchParam,
  ...listOrderFilters(['code', 'vendor', 'date', 'due_date', 'total', 'outstanding']),
});

export type APBillSearch = z.infer<typeof apBillSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const apBillSearchDefaults: APBillSearch = {
  page: 1,
  vendor_id: '',
  status: 'all',
  posting_date_from: '',
  posting_date_to: '',
  due_date_from: '',
  due_date_to: '',
  tax_invoice_recorded: '',
  settlement_status: '',
  search: '',
  sort: '',
  queue: '',
};

export const postingDateRange: DateRange<APBillSearch> = {
  from: 'posting_date_from',
  to: 'posting_date_to',
};

export const billDueDateRange: DateRange<APBillSearch> = {
  from: 'due_date_from',
  to: 'due_date_to',
};

/** The Vendor a new Tagihan Vendor is opened for, if any. */
export const newAPBillSearchSchema = z.object({
  vendor_id: z.uuid().optional().catch(undefined),
});
