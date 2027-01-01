import { z } from 'zod';

import type { CreateFiscalYearRequest, FiscalPeriod, FiscalYear } from './api/client';
import { dateParts, formatDate } from './dates';
import { messages } from './messages';
import { monthNames } from './months';

const text = messages.fiscalPeriods;

/** "Maret 2026": a Fiscal Period is one calendar month. */
export function periodName(period: FiscalPeriod): string {
  const { year, month } = dateParts(period.start_date);
  return `${monthNames[month - 1] ?? ''} ${String(year)}`;
}

/** "1 Apr 2026 – 31 Mar 2027", for a Fiscal Year or a Fiscal Period. */
export function formatDateRange({
  start_date,
  end_date,
}: {
  start_date: string;
  end_date: string;
}) {
  return `${formatDate(start_date)} – ${formatDate(end_date)}`;
}

export const newFiscalYearSchema = z.object({
  start_year: z
    .number({ error: text.startYearInvalid })
    .int({ error: text.startYearInvalid })
    .min(1900, { error: text.startYearInvalid })
    .max(9998, { error: text.startYearInvalid }),
}) satisfies z.ZodType<CreateFiscalYearRequest>;

export type NewFiscalYearValues = z.infer<typeof newFiscalYearSchema>;

/**
 * The order the years are worked in: the year of the earliest open period first and those after it,
 * then the years whose periods are all closed, newest first.
 */
export function inOrderOfWork<Year extends Pick<FiscalYear, 'start_date' | 'periods'>>(
  years: readonly Year[],
): Year[] {
  const open = (year: Year) => year.periods.some(({ status }) => status === 'OPEN');
  return years.toSorted((a, b) => {
    if (open(a) !== open(b)) {
      return open(a) ? -1 : 1;
    }
    // API dates compare as their text does.
    const older = a.start_date.localeCompare(b.start_date);
    return open(a) ? older : -older;
  });
}
