import { z } from 'zod';

import { messages } from './messages';
// As long as the reason of a void may be.
import { maxReasonLength } from './voidForm';

const text = messages.returnForm;

/**
 * Why a document is returned to Draf. The server says whether it may be left empty, which turns on
 * who submitted it.
 */
export const returnSchema = z.object({
  reason: z
    .string()
    .trim()
    .max(maxReasonLength, { error: text.tooLong(maxReasonLength) }),
});

export type ReturnValues = z.infer<typeof returnSchema>;

/** The fields the return dialog shows the server's errors on. */
export const returnFields = ['reason'] as const;
