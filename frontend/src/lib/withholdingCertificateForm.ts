import { z } from 'zod';

import { requiredDate } from './dates';
import { messages } from './messages';

const text = messages.withholdingCertificates;

// The number of a Bukti Potong is the Pelanggan's own text; the server keeps what is sent, trimmed.
export const receiveSchema = z.object({
  number: z.string().trim().min(1, { error: text.numberRequired }),
  received_date: requiredDate(text.dateRequired),
});

export type ReceiveValues = z.infer<typeof receiveSchema>;

export const receiveDefaults: ReceiveValues = { number: '', received_date: '' };

/** The fields the receive dialog shows the server's errors on. */
export const receiveFields = ['number', 'received_date'] as const;
