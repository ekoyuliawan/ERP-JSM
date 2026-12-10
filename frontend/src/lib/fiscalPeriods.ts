import { z } from 'zod';

import type { CreateFiscalYearRequest, FiscalPeriod, FiscalYear } from './api/client';
import { messages } from './messages';
import { monthNames } from './months';

const text = messages.fiscalPeriods;

/** Splits an API date ("2026-03-01") without going through a time zone. */
function dateParts(date: string): { year: number; month: number; day: number } {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return { year, month, day };
}

/** "Maret 2026": a Fiscal Period is one calendar month. */
export function periodName(period: FiscalPeriod): string {
  const { year, month } = dateParts(period.start_date);
  return `${monthNames[month - 1] ?? ''} ${String(year)}`;
}

const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });

export function formatDate(date: string): string {
  const { year, month, day } = dateParts(date);
  return dateFormat.format(Date.UTC(year, month - 1, day));
}

/**
 * The only periods that may change status: closed periods run unbroken from the very first
 * one, so only the first OPEN period can close and only the last CLOSED one can reopen.
 * Years come newest first, as the API lists them.
 */
export function changeablePeriods(years: FiscalYear[]): {
  toClose: string | undefined;
  toReopen: string | undefined;
} {
  const oldestFirst = years.toReversed().flatMap((year) => year.periods);
  return {
    toClose: oldestFirst.find((p) => p.status === 'OPEN')?.id,
    toReopen: oldestFirst.findLast((p) => p.status === 'CLOSED')?.id,
  };
}

/** The year a new Fiscal Year must start in to follow `newest`, or this year if none exists. */
export function nextStartYear(newest: FiscalYear | undefined, today = new Date()): number {
  if (newest === undefined) {
    return today.getFullYear();
  }
  const { year, month } = dateParts(newest.end_date);
  // The day after a Fiscal Year ends is the first of the next month.
  return month === 12 ? year + 1 : year;
}

export const newFiscalYearSchema = z.object({
  start_year: z
    .number({ error: text.startYearInvalid })
    .int({ error: text.startYearInvalid })
    .min(1900, { error: text.startYearInvalid })
    .max(9998, { error: text.startYearInvalid }),
}) satisfies z.ZodType<CreateFiscalYearRequest>;

export type NewFiscalYearValues = z.infer<typeof newFiscalYearSchema>;
