import { z } from 'zod';

import { requiredDate } from './dates';
import type { Currency, OpeningReceivable, OpeningReceivableInput } from './api/client';
import { documentFields, documentLines, documentText } from './documentForm';
import { messages } from './messages';
import { decimalPlaces, formatAmount, isPositive, parseAmount, subtractAmounts } from './money';

const text = messages.openingReceivables;

/** A line as the form holds it: amounts as typed (id-ID), an unchosen id as "". */
export interface OpeningReceivableLineValues {
  customer_id: string;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  outstanding_amount: string;
  estimated_pph23: string;
}

export interface OpeningReceivableValues {
  document_date: string;
  notes: string;
  lines: OpeningReceivableLineValues[];
}

/** An amount typed in a line: required or optional, held to the currency's decimals. */
function amountText(
  { code, minor_unit }: Currency,
  messagesFor: { required?: string; invalid: string },
) {
  return z.string().superRefine((value, ctx) => {
    const parsed = parseAmount(value);
    if (parsed === null) {
      if (value.trim() !== '' || messagesFor.required !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: value.trim() === '' ? (messagesFor.required ?? '') : messagesFor.invalid,
        });
      }
    } else if (decimalPlaces(parsed) > minor_unit) {
      ctx.addIssue({ code: 'custom', message: text.amountDecimals(minor_unit, code) });
    }
  });
}

/** The draft rules the server also checks, so most mistakes show before saving. */
export function openingReceivableSchema(currency: Currency) {
  const line = z
    .object({
      customer_id: z.string().min(1, { error: text.customerRequired }),
      invoice_number: documentText('short', text.invoiceNumberRequired),
      invoice_date: requiredDate(text.invoiceDateRequired),
      due_date: requiredDate(text.dueDateRequired),
      outstanding_amount: amountText(currency, {
        required: text.outstandingRequired,
        invalid: text.outstandingInvalid,
      }),
      estimated_pph23: amountText(currency, { invalid: text.pph23Invalid }),
    })
    .superRefine((value, ctx) => {
      // ISO dates compare correctly as text.
      if (value.due_date < value.invoice_date) {
        ctx.addIssue({ code: 'custom', path: ['due_date'], message: text.dueBeforeInvoice });
      }
      const outstanding = parseAmount(value.outstanding_amount);
      if (outstanding === null) {
        return;
      }
      if (!isPositive(outstanding)) {
        ctx.addIssue({
          code: 'custom',
          path: ['outstanding_amount'],
          message: text.outstandingPositive,
        });
        return;
      }
      const pph23 = parseAmount(value.estimated_pph23);
      if (pph23 !== null && !isPositive(subtractAmounts(outstanding, pph23))) {
        ctx.addIssue({
          code: 'custom',
          path: ['estimated_pph23'],
          message: text.pph23NotBelowOutstanding,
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
        if (value.invoice_date > values.document_date) {
          ctx.addIssue({
            code: 'custom',
            path: ['lines', index, 'invoice_date'],
            message: text.invoiceAfterDate,
          });
        }
      });
    }) satisfies z.ZodType<OpeningReceivableValues>;
}

const headerFields = ['document_date', 'notes'] as const;
const lineFields = [
  'customer_id',
  'invoice_number',
  'invoice_date',
  'due_date',
  'outstanding_amount',
  'estimated_pph23',
] as const;

/** Every field the form shows a server error on, for a form with `lineCount` lines. */
export function openingReceivableFields(lineCount: number) {
  return documentFields(headerFields, lineFields, lineCount);
}

export function emptyLine(): OpeningReceivableLineValues {
  return {
    customer_id: '',
    invoice_number: '',
    invoice_date: '',
    due_date: '',
    outstanding_amount: '',
    estimated_pph23: '',
  };
}

export function newOpeningReceivableValues(today: string): OpeningReceivableValues {
  return { document_date: today, notes: '', lines: [emptyLine()] };
}

export function openingReceivableValues(document: OpeningReceivable): OpeningReceivableValues {
  const minorUnit = document.currency.minor_unit;
  return {
    document_date: document.document_date,
    notes: document.notes ?? '',
    lines: document.lines.map((line) => ({
      customer_id: line.customer.id,
      invoice_number: line.invoice_number,
      invoice_date: line.invoice_date,
      due_date: line.due_date,
      outstanding_amount: formatAmount(line.outstanding_amount, minorUnit),
      estimated_pph23: isPositive(line.estimated_pph23)
        ? formatAmount(line.estimated_pph23, minorUnit)
        : '',
    })),
  };
}

/** The request for values that passed the schema: amounts become exact decimal strings. */
export function openingReceivableInput(values: OpeningReceivableValues): OpeningReceivableInput {
  return {
    document_date: values.document_date,
    ...(values.notes === '' ? {} : { notes: values.notes }),
    lines: values.lines.map((line) => ({
      customer_id: line.customer_id,
      invoice_number: line.invoice_number,
      invoice_date: line.invoice_date,
      due_date: line.due_date,
      outstanding_amount: parseAmount(line.outstanding_amount) ?? line.outstanding_amount,
      ...(line.estimated_pph23 === ''
        ? {}
        : { estimated_pph23: parseAmount(line.estimated_pph23) ?? line.estimated_pph23 }),
    })),
  };
}
