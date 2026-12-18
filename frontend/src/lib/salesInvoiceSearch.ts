import { z } from 'zod';

import { type DateRange, dateBound, documentSearchSchema } from './documentSearch';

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
  tax_invoice_recorded: z.enum(['', 'missing']).default('').catch(''),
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
};

export const invoiceDateRange: DateRange<SalesInvoiceSearch> = {
  from: 'invoice_date_from',
  to: 'invoice_date_to',
};

export const dueDateRange: DateRange<SalesInvoiceSearch> = {
  from: 'due_date_from',
  to: 'due_date_to',
};
