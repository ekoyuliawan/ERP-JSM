import { z } from 'zod';

import { requiredDate } from './dates';
import { messages } from './messages';

const text = messages.salesInvoices;

/** Kode dan Nomor Seri Faktur Pajak of Coretax: 2 + 2 + 13 digits, written without separators. */
const taxInvoiceNumberPattern = /^[0-9]{17}$/;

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
