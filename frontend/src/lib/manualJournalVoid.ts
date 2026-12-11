import { z } from 'zod';

import { messages } from './messages';

const text = messages.manualJournals;

// The reason becomes the description of the Jurnal Pembalik, so it has a description's limit.
const maxReasonLength = 500;

export const voidSchema = z.object({
  void_date: z.iso.date({ error: text.voidDateRequired }),
  reason: z
    .string()
    .trim()
    .min(1, { error: text.voidReasonRequired })
    .max(maxReasonLength, { error: text.tooLong(maxReasonLength) }),
});

export type VoidValues = z.infer<typeof voidSchema>;

/** The fields the void dialog shows the server's errors on. */
export const voidFields = ['void_date', 'reason'] as const;
