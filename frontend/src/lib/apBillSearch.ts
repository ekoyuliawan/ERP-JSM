import type { z } from 'zod';

import { type DateRange, dateBound, documentSearchSchema, optionalId } from './documentSearch';
import { taxInvoiceSearchParam } from './taxInvoiceForm';

export const apBillSearchSchema = documentSearchSchema({
  vendor_id: optionalId,
  posting_date_from: dateBound,
  posting_date_to: dateBound,
  due_date_from: dateBound,
  due_date_to: dateBound,
  tax_invoice_recorded: taxInvoiceSearchParam,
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
};

export const postingDateRange: DateRange<APBillSearch> = {
  from: 'posting_date_from',
  to: 'posting_date_to',
};

export const billDueDateRange: DateRange<APBillSearch> = {
  from: 'due_date_from',
  to: 'due_date_to',
};
