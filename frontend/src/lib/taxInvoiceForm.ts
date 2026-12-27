import { z } from 'zod';

import type { TaxInvoiceInput } from './api/client';
import { requiredDate } from './dates';
import { messages } from './messages';

const text = messages.salesInvoices;

/** Kode dan Nomor Seri Faktur Pajak of Coretax: 2 + 2 + 13 digits, written without separators. */
export const taxInvoiceNumberPattern = /^[0-9]{17}$/;

export const taxInvoiceSchema = z.object({
  number: z
    .string()
    .trim()
    .min(1, { error: text.taxInvoiceNumberRequired })
    .regex(taxInvoiceNumberPattern, { error: text.taxInvoiceNumberInvalid }),
  date: requiredDate(text.taxInvoiceDateRequired),
});

export type TaxInvoiceValues = z.infer<typeof taxInvoiceSchema>;

export const taxInvoiceFields = ['number', 'date'] as const;

/** What Catat Faktur Pajak sends for the document it records on. */
export interface TaxInvoiceChange extends TaxInvoiceInput {
  id: string;
}

/** The URL keeps the "Faktur Pajak belum ..." filter as text; "" lifts it. */
export const taxInvoiceSearchParam = z.enum(['', 'missing']).default('').catch('');

/** The list query with that filter as the endpoints take it: a boolean. */
export function taxInvoiceListQuery<Query extends { tax_invoice_recorded?: string }>({
  tax_invoice_recorded: recorded,
  ...query
}: Query) {
  return { ...query, ...(recorded === 'missing' ? { tax_invoice_recorded: false } : {}) };
}
