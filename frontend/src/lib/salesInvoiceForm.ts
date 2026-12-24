import { z } from 'zod';

import { isBefore, requiredDate } from './dates';
import type { SalesInvoice, SalesInvoiceInput } from './api/client';
import { documentFields, documentLines, documentText } from './documentForm';
import { messages } from './messages';
import { decimalPlaces, formatAmount, formatQuantity, isPositive, parseAmount } from './money';

const text = messages.salesInvoices;

/** How the estimate of a withholding Customer's PPh 23 is labelled, on the form and the invoice. */
export const estimatedPph23Caption = {
  id: 'sales-invoice-estimated-pph23',
  label: text.estimatedPph23Label,
};

/** Quantities and unit prices are Decimal4. */
const maxDecimals = 4;

/** A line as the form holds it: numbers as typed (id-ID), an unchosen id as "". */
export interface SalesInvoiceLineValues {
  item_id: string;
  description: string;
  quantity: string;
  unit_price: string;
  tax_code_id: string;
  cost_center_id: string;
}

export interface SalesInvoiceValues {
  customer_id: string;
  invoice_date: string;
  due_date: string;
  customer_reference: string;
  notes: string;
  lines: SalesInvoiceLineValues[];
}

function decimalText(messagesFor: { required: string; invalid: string }, positive: boolean) {
  return z.string().superRefine((value, ctx) => {
    const parsed = parseAmount(value);
    if (parsed === null) {
      ctx.addIssue({
        code: 'custom',
        message: value.trim() === '' ? messagesFor.required : messagesFor.invalid,
      });
    } else if (positive && !isPositive(parsed)) {
      ctx.addIssue({ code: 'custom', message: text.quantityPositive });
    } else if (decimalPlaces(parsed) > maxDecimals) {
      ctx.addIssue({ code: 'custom', message: text.tooManyDecimals(maxDecimals) });
    }
  });
}

/** The draft rules the server also checks, so most mistakes show before saving. */
export const salesInvoiceSchema = z
  .object({
    customer_id: z.string().min(1, { error: text.customerRequired }),
    invoice_date: requiredDate(text.invoiceDateRequired),
    due_date: requiredDate(text.dueDateRequired),
    customer_reference: documentText('short'),
    notes: documentText('long'),
    lines: documentLines(
      z.object({
        item_id: z.string().min(1, { error: text.itemRequired }),
        description: documentText('long', text.descriptionRequired),
        quantity: decimalText(
          { required: text.quantityRequired, invalid: text.quantityInvalid },
          true,
        ),
        unit_price: decimalText(
          { required: text.priceRequired, invalid: text.priceInvalid },
          false,
        ),
        tax_code_id: z.string(),
        cost_center_id: z.string(),
      }),
    ),
  })
  .refine(({ invoice_date, due_date }) => !isBefore(due_date, invoice_date), {
    path: ['due_date'],
    error: text.dueBeforeInvoice,
  }) satisfies z.ZodType<SalesInvoiceValues>;

const headerFields = [
  'customer_id',
  'invoice_date',
  'due_date',
  'customer_reference',
  'notes',
] as const;
const lineFields = [
  'item_id',
  'description',
  'quantity',
  'unit_price',
  'tax_code_id',
  'cost_center_id',
] as const;

/** Every field the form shows a server error on, for a form with `lineCount` lines. */
export function salesInvoiceFields(lineCount: number) {
  return documentFields(headerFields, lineFields, lineCount);
}

export function emptyLine(): SalesInvoiceLineValues {
  return {
    item_id: '',
    description: '',
    quantity: '',
    unit_price: '',
    tax_code_id: '',
    cost_center_id: '',
  };
}

export function newSalesInvoiceValues(today: string): SalesInvoiceValues {
  return {
    customer_id: '',
    invoice_date: today,
    due_date: today,
    customer_reference: '',
    notes: '',
    lines: [emptyLine()],
  };
}

export function salesInvoiceValues(invoice: SalesInvoice): SalesInvoiceValues {
  return {
    customer_id: invoice.customer.id,
    invoice_date: invoice.invoice_date,
    due_date: invoice.due_date,
    customer_reference: invoice.customer_reference ?? '',
    notes: invoice.notes ?? '',
    lines: invoice.lines.map((line) => ({
      item_id: line.item.id,
      description: line.description,
      quantity: formatQuantity(line.quantity),
      unit_price: formatAmount(line.unit_price, invoice.currency.minor_unit),
      tax_code_id: line.tax_code?.id ?? '',
      cost_center_id: line.cost_center?.id ?? '',
    })),
  };
}

/** The request for values that passed the schema: numbers become exact decimal strings. */
export function salesInvoiceInput(values: SalesInvoiceValues): SalesInvoiceInput {
  return {
    customer_id: values.customer_id,
    invoice_date: values.invoice_date,
    due_date: values.due_date,
    ...(values.customer_reference === '' ? {} : { customer_reference: values.customer_reference }),
    ...(values.notes === '' ? {} : { notes: values.notes }),
    lines: values.lines.map((line) => ({
      item_id: line.item_id,
      description: line.description,
      quantity: parseAmount(line.quantity) ?? line.quantity,
      unit_price: parseAmount(line.unit_price) ?? line.unit_price,
      ...(line.tax_code_id === '' ? {} : { tax_code_id: line.tax_code_id }),
      ...(line.cost_center_id === '' ? {} : { cost_center_id: line.cost_center_id }),
    })),
  };
}
