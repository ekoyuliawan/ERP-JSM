import { z } from 'zod';

import type { CreateFiscalYearRequest, FiscalPeriod } from './api/client';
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

/** "10 Des 2026", for an API date. */
export function formatDate(date: string): string {
  const { year, month, day } = dateParts(date);
  return dateFormat.format(Date.UTC(year, month - 1, day));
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
