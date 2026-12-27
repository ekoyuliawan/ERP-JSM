import { z } from 'zod';

import { isBefore, requiredDate } from './dates';
import type { Currency, OpeningPayable, OpeningPayableInput } from './api/client';
import { documentFields, documentLines, documentText, typedAmount } from './documentForm';
import { messages } from './messages';
import { formatAmount, isPositive, parseAmount } from './money';

const text = messages.openingPayables;

/** A line as the form holds it: its amount as typed (id-ID), an unchosen Vendor as "". */
export interface OpeningPayableLineValues {
  vendor_id: string;
  vendor_bill_number: string;
  bill_date: string;
  due_date: string;
  outstanding_amount: string;
}

export interface OpeningPayableValues {
  document_date: string;
  notes: string;
  lines: OpeningPayableLineValues[];
}

/** The draft rules the server also checks, so most mistakes show before saving. */
export function openingPayableSchema(currency: Currency) {
  const line = z
    .object({
      vendor_id: z.string().min(1, { error: text.vendorRequired }),
      vendor_bill_number: documentText('short', text.billNumberRequired),
      bill_date: requiredDate(text.billDateRequired),
      due_date: requiredDate(text.dueDateRequired),
      outstanding_amount: typedAmount(currency, text, {
        required: text.outstandingRequired,
        invalid: text.outstandingInvalid,
      }),
    })
    .superRefine((value, ctx) => {
      if (isBefore(value.due_date, value.bill_date)) {
        ctx.addIssue({ code: 'custom', path: ['due_date'], message: text.dueBeforeBill });
      }
      const outstanding = parseAmount(value.outstanding_amount);
      if (outstanding !== null && !isPositive(outstanding)) {
        ctx.addIssue({
          code: 'custom',
          path: ['outstanding_amount'],
          message: text.outstandingPositive,
        });
      }
    });
  return z
    .object({
      document_date: requiredDate(text.dateRequired),
      notes: documentText('long'),
      lines: documentLines(line),
    })
    .superRefine((values, ctx) => {
      values.lines.forEach((value, index) => {
        if (isBefore(values.document_date, value.bill_date)) {
          ctx.addIssue({
            code: 'custom',
            path: ['lines', index, 'bill_date'],
            message: text.billAfterDate,
          });
        }
      });
    }) satisfies z.ZodType<OpeningPayableValues>;
}

const headerFields = ['document_date', 'notes'] as const;
const lineFields = [
  'vendor_id',
  'vendor_bill_number',
  'bill_date',
  'due_date',
  'outstanding_amount',
] as const;

/** Every field the form shows a server error on, for a form with `lineCount` lines. */
export function openingPayableFields(lineCount: number) {
  return documentFields(headerFields, lineFields, lineCount);
}

export function emptyOldBill(): OpeningPayableLineValues {
  return {
    vendor_id: '',
    vendor_bill_number: '',
    bill_date: '',
    due_date: '',
    outstanding_amount: '',
  };
}

export function newOpeningPayableValues(today: string): OpeningPayableValues {
  return { document_date: today, notes: '', lines: [emptyOldBill()] };
}

export function openingPayableValues(document: OpeningPayable): OpeningPayableValues {
  const minorUnit = document.currency.minor_unit;
  return {
    document_date: document.document_date,
    notes: document.notes ?? '',
    lines: document.lines.map((line) => ({
      vendor_id: line.vendor.id,
      vendor_bill_number: line.vendor_bill_number,
      bill_date: line.bill_date,
      due_date: line.due_date,
      outstanding_amount: formatAmount(line.outstanding_amount, minorUnit),
    })),
  };
}

/** The request for values that passed the schema: amounts become exact decimal strings. */
export function openingPayableInput(values: OpeningPayableValues): OpeningPayableInput {
  return {
    document_date: values.document_date,
    ...(values.notes === '' ? {} : { notes: values.notes }),
    lines: values.lines.map((line) => ({
      vendor_id: line.vendor_id,
      vendor_bill_number: line.vendor_bill_number,
      bill_date: line.bill_date,
      due_date: line.due_date,
      outstanding_amount: parseAmount(line.outstanding_amount) ?? line.outstanding_amount,
    })),
  };
}
