import { z } from 'zod';

import { requiredDate } from './dates';
import { messages } from './messages';

const text = messages.voidForm;

// The reason becomes the description of the Jurnal Pembalik, so it has a description's limit.
export const maxReasonLength = 500;

/** A void of a posted document: the date of its Jurnal Pembalik and why. */
export const voidSchema = z.object({
  void_date: requiredDate(text.dateRequired),
  reason: z
    .string()
    .trim()
    .min(1, { error: text.reasonRequired })
    .max(maxReasonLength, { error: text.tooLong(maxReasonLength) }),
});

export type VoidValues = z.infer<typeof voidSchema>;

/** The fields the void dialog shows the server's errors on. */
export const voidFields = ['void_date', 'reason'] as const;
