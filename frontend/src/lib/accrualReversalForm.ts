import { z } from 'zod';

import { formatDate, isBefore, requiredDate } from './dates';
import { messages } from './messages';

const text = messages.manualJournals;

/** The date of the accrual reversal of a journal dated `journalDate`, which it must be after. */
export function accrualReversalSchema(journalDate: string) {
  return z.object({
    journal_date: requiredDate(text.reverseDateRequired).refine(
      (date) => isBefore(journalDate, date),
      { error: text.reverseDateNotAfter(formatDate(journalDate)) },
    ),
  });
}

export type AccrualReversalValues = z.infer<ReturnType<typeof accrualReversalSchema>>;

/** The fields the dialog shows the server's errors on. */
export const accrualReversalFields = ['journal_date'] as const;
