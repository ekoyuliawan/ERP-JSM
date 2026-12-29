import { z } from 'zod';

import {
  type DateRange,
  dateBound,
  documentSearchSchema,
  listOrderFilters,
} from './documentSearch';
import { settlementSearchParam } from './settlementSearch';
import { taxInvoiceSearchParam } from './taxInvoiceForm';

export const salesInvoiceSearchSchema = documentSearchSchema({
  customer_id: z
    .union([z.uuid(), z.literal('')])
    .default('')
    .catch(''),
  invoice_date_from: dateBound,
  invoice_date_to: dateBound,
  due_date_from: dateBound,
  due_date_to: dateBound,
  // `missing` keeps the posted invoices whose Faktur Pajak is not recorded yet. Not `false`: the
  // router would read that text back as a boolean.
  tax_invoice_recorded: taxInvoiceSearchParam,
  settlement_status: settlementSearchParam,
  ...listOrderFilters(['code', 'customer', 'date', 'due_date', 'total', 'outstanding']),
});

export type SalesInvoiceSearch = z.infer<typeof salesInvoiceSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const salesInvoiceSearchDefaults: SalesInvoiceSearch = {
  page: 1,
  customer_id: '',
  status: 'all',
  invoice_date_from: '',
  invoice_date_to: '',
  due_date_from: '',
  due_date_to: '',
  tax_invoice_recorded: '',
  settlement_status: '',
  search: '',
  sort: '',
  queue: '',
};

export const invoiceDateRange: DateRange<SalesInvoiceSearch> = {
  from: 'invoice_date_from',
  to: 'invoice_date_to',
};

export const dueDateRange: DateRange<SalesInvoiceSearch> = {
  from: 'due_date_from',
  to: 'due_date_to',
};

/**
 * What the form of a new Faktur Penjualan may be opened with: the invoice it copies, as that one's
 * page links to it. A value that is no id is left out, so the form opens empty instead of failing.
 */
export const newSalesInvoiceSearchSchema = z.object({
  copy_of: z.uuid().optional().catch(undefined),
  customer_id: z.uuid().optional().catch(undefined),
});
