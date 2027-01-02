import { z } from 'zod';

import type { TaxInvoiceInput } from './api/client';
import { addMonths, formatDate, isBefore, isDate, requiredDate } from './dates';
import { messages } from './messages';

const text = messages.salesInvoices;

/** Kode dan Nomor Seri Faktur Pajak of Coretax: 2 + 2 + 13 digits, written without separators. */
export const taxInvoiceNumberPattern = /^[0-9]{17}$/;

/** Digits 3 and 4 are the status code: 00 is normal, any other a Faktur Pajak Pengganti. */
export function isPengganti(number: string): boolean {
  return taxInvoiceNumberPattern.test(number) && number.slice(2, 4) !== '00';
}

/**
 * Whether the User dates the Faktur Pajak a Pengganti typed replaces, `recorded` being the number
 * the document holds, "" for none. A document holding its predecessor (the same serial number, the
 * last 13 digits) keeps the date it has; the same number recorded again may correct it.
 */
export function asksFirstDate(number: string, recorded: string): boolean {
  const typed = number.trim();
  return isPengganti(typed) && (recorded === typed || recorded.slice(4) !== typed.slice(4));
}

/** What is wrong with the date typed for the replaced Faktur Pajak, undefined when nothing. */
function firstDateProblem(values: TaxInvoiceValues, recorded: string): string | undefined {
  const { number, date, first_date: firstDate } = values;
  if (!asksFirstDate(number, recorded)) {
    return undefined;
  }
  if (firstDate === '') {
    // Recorded again, the same number keeps the date the document holds.
    return number.trim() === recorded ? undefined : text.taxInvoiceFirstDateRequired;
  }
  if (!isDate(firstDate)) {
    return messages.date.unreadable;
  }
  return isBefore(date, firstDate) ? text.taxInvoiceFirstDateAfter : undefined;
}

/**
 * The date of the first Faktur Pajak of what the dialog holds, which is what lateness is judged
 * by; "" while it is not known. A Pengganti leaves it to the Faktur Pajak it replaces: typed, or
 * kept by the document, whose number is `recorded.number`.
 */
export function firstTaxInvoiceDate(
  values: TaxInvoiceValues,
  recorded: { number: string; first_date: string } | undefined,
): string {
  const number = values.number.trim();
  // Until the number is whole, it may yet be a Pengganti, whose own date counts for nothing here.
  if (!taxInvoiceNumberPattern.test(number)) {
    return '';
  }
  if (!isPengganti(number)) {
    return values.date;
  }
  const held = recorded?.number ?? '';
  if (asksFirstDate(number, held) && (values.first_date !== '' || number !== held)) {
    return values.first_date;
  }
  return recorded?.first_date ?? '';
}

/** What a kind of document says about its Faktur Pajak dated late, given the date judged by. */
export interface TaxInvoiceLateness {
  /** The invoice date, or the day the money was first received; undefined while there is none. */
  since: string | undefined;
  late: (since: string) => string;
  lapsed: (since: string) => string;
}

/**
 * The warning for a first Faktur Pajak dated `firstDate`, null for none. Within the month of
 * `since` it may be a Faktur Pajak gabungan, dated up to the end of that month; more than three
 * months after, it counts as not made.
 */
export function taxInvoiceLateWarning(
  firstDate: string,
  { since, late, lapsed }: TaxInvoiceLateness,
): string | null {
  if (since === undefined || !isDate(firstDate) || firstDate.slice(0, 7) <= since.slice(0, 7)) {
    return null;
  }
  const words = isBefore(addMonths(since, 3), firstDate) ? lapsed : late;
  return words(formatDate(since));
}

export function taxInvoiceSchema(recorded: string) {
  return z
    .object({
      number: z
        .string()
        .trim()
        .min(1, { error: text.taxInvoiceNumberRequired })
        .regex(taxInvoiceNumberPattern, { error: text.taxInvoiceNumberInvalid }),
      date: requiredDate(text.taxInvoiceDateRequired),
      first_date: z.string(),
    })
    .superRefine((values, ctx) => {
      const problem = firstDateProblem(values, recorded);
      if (problem !== undefined) {
        ctx.addIssue({ code: 'custom', path: ['first_date'], message: problem });
      }
    });
}

export type TaxInvoiceValues = z.infer<ReturnType<typeof taxInvoiceSchema>>;

export const taxInvoiceFields = ['number', 'date', 'first_date'] as const;

/** What of the dialog is sent: the date replaced only where it was asked. */
export function taxInvoiceInput(values: TaxInvoiceValues, recorded: string): TaxInvoiceInput {
  const { number, date, first_date } = values;
  return asksFirstDate(number, recorded) && first_date !== ''
    ? { number, date, first_date }
    : { number, date };
}

/** What Catat Faktur Pajak sends for the document it records on. */
export interface TaxInvoiceChange extends TaxInvoiceInput {
  id: string;
}

/** The URL keeps the "Faktur Pajak belum ..." filter as text; "" lifts it. */
export const taxInvoiceSearchParam = z.enum(['', 'missing']).default('').catch('');

/** The list query with that filter as the endpoints take it: a boolean. */
export function taxInvoiceListQuery<Query extends { tax_invoice_recorded?: string }>({
  tax_invoice_recorded: recorded,
  ...query
}: Query) {
  return { ...query, ...(recorded === 'missing' ? { tax_invoice_recorded: false } : {}) };
}
