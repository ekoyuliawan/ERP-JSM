import { z } from 'zod';

import { requiredDate } from './dates';
import { messages } from './messages';

const text = messages.vendorWithholdings;

// The number Coretax gave the Bukti Potong; the server keeps what is sent, trimmed.
export const vendorWithholdingSchema = z.object({
  number: z.string().trim().min(1, { error: text.numberRequired }),
  date: requiredDate(text.dateRequired),
});

export type VendorWithholdingValues = z.infer<typeof vendorWithholdingSchema>;

/** The fields the record dialog shows the server's errors on. */
export const vendorWithholdingFields = ['number', 'date'] as const;
