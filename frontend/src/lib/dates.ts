import { z } from 'zod';

import { messages } from './messages';
import { monthNames, monthYear } from './months';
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

/** The API date `months` after `date`; the last day of that month where it has no such day. */
export function addMonths(date: string, months: number): string {
  const { year, month, day } = dateParts(date);
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDay)))
    .toISOString()
    .slice(0, 10);
}

/** The first day of the month after `date`, e.g. 2027-01-01 after 2026-12-31. */
export function firstOfNextMonth(date: string): string {
  const { year, month } = dateParts(date);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

/** How many days `to` is after `from`, negative when before, counted on the calendar. */
export function daysBetween(from: string, to: string): number {
  const at = (date: string) => {
    const { year, month, day } = dateParts(date);
    return Date.UTC(year, month - 1, day);
  };
  return (at(to) - at(from)) / 86_400_000;
}

const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });

/** "10 Des 2026", for an API date. */
export function formatDate(date: string): string {
  const { year, month, day } = dateParts(date);
  return dateFormat.format(Date.UTC(year, month - 1, day));
}

/** "17 Apr", for an API date whose year the reader knows, such as one a few days from now. */
export function formatDayMonth(date: string): string {
  return formatDate(date).slice(0, -5);
}

/** "1 Feb – 30 Apr 2026": the year once when both ends share it. Either end may be open. */
export function formatDateRange(from: string, to: string): string {
  const text = messages.documentList;
  if (!isDate(from)) {
    return isDate(to) ? text.datesTo(formatDate(to)) : text.allDates;
  }
  if (!isDate(to)) {
    return text.datesFrom(formatDate(from));
  }
  const start = formatDate(from);
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return text.dateRange(sameYear ? start.slice(0, -5) : start, formatDate(to));
}

const shortYearFormat = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  year: '2-digit',
  timeZone: 'UTC',
});

/**
 * "1 Des 26 – 31 Jan 27" for a range that crosses a year, whose whole years do not fit every bar;
 * any other as formatDateRange writes it.
 */
export function formatShortDateRange(from: string, to: string): string {
  if (!isDate(from) || !isDate(to) || from.slice(0, 4) === to.slice(0, 4)) {
    return formatDateRange(from, to);
  }
  const short = (date: string) => {
    const { year, month, day } = dateParts(date);
    return shortYearFormat.format(Date.UTC(year, month - 1, day));
  };
  return messages.documentList.dateRange(short(from), short(to));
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

const weekdayDateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeZone: 'UTC' });

/** "Rabu, 15 April 2026", for an API date. */
export function formatWeekdayDate(date: string): string {
  const { year, month, day } = dateParts(date);
  return weekdayDateFormat.format(Date.UTC(year, month - 1, day));
}

/** "1 Maret 2026 s.d. 31 Maret 2026". */
export function formatLongRange({ date_from, date_to }: ReportRange): string {
  return `${formatLongDate(date_from)} s.d. ${formatLongDate(date_to)}`;
}

/** "1 Jan 2026 – 31 Mar 2026", a statement's column heading. */
export function formatRange({ date_from, date_to }: ReportRange): string {
  return `${formatDate(date_from)} – ${formatDate(date_to)}`;
}

const dateTimeFormat = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** "17 Des 2026, 09.05", the local moment an audit timestamp of the API records. */
export function formatDateTime(timestamp: string): string {
  return dateTimeFormat.format(new Date(timestamp));
}

const clockFormat = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });

/** "09.41", the time of day on this computer. */
export function formatClock(at: Date): string {
  return clockFormat.format(at);
}

/** "12 Desember 2026 09:05", the local moment a report was printed. */
export function formatPrintedAt(moment: Date): string {
  return `${formatLongDate(today(moment))} ${pad(moment.getHours())}:${pad(moment.getMinutes())}`;
}

/** Whether `value` is an API date that exists on the calendar, from the year 1000. */
export function isDate(value: string): boolean {
  // Date.UTC, which formatDate uses, reads a year below 100 as one of the 1900s.
  return !value.startsWith('0') && z.iso.date().safeParse(value).success;
}

/** Whether both are dates and `date` comes before `other`. */
export function isBefore(date: string, other: string): boolean {
  // API dates compare correctly as text.
  return isDate(date) && isDate(other) && date < other;
}

/** A date a form requires: `required` while empty, and apart from that what was typed is no date. */
export function requiredDate(required: string) {
  return z.string().refine(isDate, {
    error: (issue) => (issue.input === '' ? required : messages.date.unreadable),
  });
}

/** A date a form may leave empty. */
// Not a union with '', whose error the form resolver would take from its first member.
export function optionalDate(unreadable: string = messages.date.unreadable) {
  return z.string().refine((value) => value === '' || isDate(value), {
    error: unreadable,
  });
}

const englishMonthFormat = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });

// Month names as typed, in Indonesian and English; any start of one of three letters or more.
const typedMonths = monthNames.map((name, month) => [
  name.toLowerCase(),
  englishMonthFormat.format(Date.UTC(2000, month, 1)).toLowerCase(),
]);

function monthOf(typed: string): number | undefined {
  if (/^\d+$/.test(typed)) {
    return Number(typed);
  }
  // "Agt" is how many Indonesians shorten Agustus, though it does not start it.
  const word = typed === 'agt' ? 'agu' : typed;
  const month = typedMonths.findIndex(
    (names) => word.length >= 3 && names.some((name) => name.startsWith(word)),
  );
  return month === -1 ? undefined : month + 1;
}

// How far from today a date typed without a year is looked for: 29 Februari can be 8 years apart.
const yearsAround = [-8, -7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8];

/**
 * The API date a User meant by `typed`, always day, month, year: "1/12", "011226", "22 jan 2026".
 * A two-digit year is in the 2000s, and without a year it is the one that puts the date nearest
 * `todayDate`. An API date is read as itself. Undefined when `typed` is no date.
 */
export function readDate(typed: string, todayDate: string): string | undefined {
  const text = typed.trim().toLowerCase();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return isDate(text) ? text : undefined;
  }
  const parts =
    /^(\d{2})(\d{2})(\d{2}|\d{4})$/.exec(text) ??
    /^(\d{1,2})[\s/.-]+(\d{1,2}|[a-z]+)(?:[\s/.-]+(\d{2}|\d{4}))?$/.exec(text);
  if (parts === null) {
    return undefined;
  }
  const [, day = '', middle = '', year] = parts;
  const month = monthOf(middle);
  if (month === undefined) {
    return undefined;
  }
  const inYear = (y: number) => {
    const date = `${String(y)}-${pad(month)}-${day.padStart(2, '0')}`;
    return isDate(date) ? date : undefined;
  };
  if (year !== undefined) {
    return inYear(year.length === 2 ? 2000 + Number(year) : Number(year));
  }
  const thisYear = dateParts(todayDate).year;
  const distance = (date: string) => Math.abs(Date.parse(date) - Date.parse(todayDate));
  return yearsAround
    .flatMap((offset) => inYear(thisYear + offset) ?? [])
    .sort((a, b) => distance(a) - distance(b))[0];
}

/**
 * The month a User meant by `typed`, as the API date of its first day: "okt 2026", "10/2026",
 * "1026", or "okt" for the one nearest `todayDate`. An API date or month is read as itself, and
 * what is no month is undefined.
 */
export function readMonth(typed: string, todayDate: string): string | undefined {
  const text = typed.trim();
  const whole = /^(\d{4}-\d{2})(-\d{2})?$/.exec(text)?.[1];
  if (whole !== undefined) {
    return readDate(`${whole}-01`, todayDate);
  }
  // Read as a date on the 1st, so both isian take the same words for a month.
  return readDate(/^\d{4}(\d{2})?$/.test(text) ? `01${text}` : `1 ${text}`, todayDate);
}

/** The first and last date of the month `monthsBack` months before the one `date` is in. */
export function monthRange(date: string, monthsBack: number): { from: string; to: string } {
  const { year, month } = dateParts(date);
  // Day 0 of a month is the last day of the month before it.
  const day = (offset: number, dayOfMonth: number) =>
    new Date(Date.UTC(year, month - 1 - monthsBack + offset, dayOfMonth))
      .toISOString()
      .slice(0, 10);
  return { from: day(0, 1), to: day(1, 0) };
}

// How many Masa Pajak back a report may be asked for.
const masaBack = 36;

/**
 * The months a Laporan PPN may be asked for, this one first, as Select options valued `YYYY-MM`;
 * `chosen` is offered too when the URL names one further off.
 */
export function masaOptions(now: Date, chosen: string): { value: string; label: string }[] {
  const months = Array.from({ length: masaBack }, (_, back) =>
    monthRange(today(now), back).from.slice(0, 7),
  );
  const values = months.includes(chosen) ? months : [...months, chosen].sort().reverse();
  return values.map((value) => ({ value, label: monthYear(`${value}-01`) }));
}

/** Today in the User's own calendar, as the API writes dates. */
export function today(now = new Date()): string {
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** "30 Mar" for a date of this year, and "30 Mar 2025" for another's. */
export function shortDate(date: string): string {
  const written = formatDate(date);
  return date.slice(0, 4) === today().slice(0, 4) ? written.slice(0, -5) : written;
}
