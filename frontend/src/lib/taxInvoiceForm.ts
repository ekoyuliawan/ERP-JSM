import { z } from 'zod';

import { messages } from './messages';

const text = messages.salesInvoices;

/** Kode dan Nomor Seri Faktur Pajak of Coretax: 2 + 2 + 13 digits, written without separators. */
export const taxInvoiceNumberPattern = /^[0-9]{17}$/;

/** The Faktur Pajak a User copies from Coretax onto a posted Faktur Penjualan. */
export const taxInvoiceSchema = z.object({
  number: z
    .string()
    .trim()
    .min(1, { error: text.taxInvoiceNumberRequired })
    .regex(taxInvoiceNumberPattern, { error: text.taxInvoiceNumberInvalid }),
  date: z.iso.date({ error: text.taxInvoiceDateRequired }),
});

export type TaxInvoiceValues = z.infer<typeof taxInvoiceSchema>;

/** The fields the dialog shows the server's errors on. */
export const taxInvoiceFields = ['number', 'date'] as const;
