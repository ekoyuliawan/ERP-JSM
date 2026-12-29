import type { JournalEntry } from './api/client';
import { compareAmounts } from './money';

/** Whether an entry was made in another currency, whose amounts then read in the base one. */
export function isForeignEntry(entry: Pick<JournalEntry, 'lines'>): boolean {
  return entry.lines.some((line) => compareAmounts(line.exchange_rate, '1') !== 0);
}
