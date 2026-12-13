import type { ReportRange } from './reportSearch';

/** Splits an API date ("2026-03-01") without going through a time zone. */
export function dateParts(date: string): { year: number; month: number; day: number } {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return { year, month, day };
}

/** The API date `days` after `date`, counted on the calendar without a time zone. */
export function addDays(date: string, days: number): string {
  const { year, month, day } = dateParts(date);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });

/** "10 Des 2026", for an API date. */
export function formatDate(date: string): string {
  const { year, month, day } = dateParts(date);
  return dateFormat.format(Date.UTC(year, month - 1, day));
}

const longDateFormat = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "1 Maret 2026", for an API date, as a printed report's kop writes it. */
export function formatLongDate(date: string): string {
  const { year, month, day } = dateParts(date);
  return longDateFormat.format(Date.UTC(year, month - 1, day));
}

/** "1 Maret 2026 s.d. 31 Maret 2026". */
export function formatLongRange({ date_from, date_to }: ReportRange): string {
  return `${formatLongDate(date_from)} s.d. ${formatLongDate(date_to)}`;
}

/** "1 Jan 2026 – 31 Mar 2026", a statement's column heading. */
export function formatRange({ date_from, date_to }: ReportRange): string {
  return `${formatDate(date_from)} – ${formatDate(date_to)}`;
}

/** "12 Desember 2026 09:05", the local moment a report was printed. */
export function formatPrintedAt(moment: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = `${String(moment.getFullYear())}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;
  return `${formatLongDate(day)} ${pad(moment.getHours())}:${pad(moment.getMinutes())}`;
}

/** Today in the User's own calendar, as the API writes dates. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
