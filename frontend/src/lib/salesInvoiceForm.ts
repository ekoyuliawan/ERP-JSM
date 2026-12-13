import { z } from 'zod';

import type { SalesInvoice, SalesInvoiceInput } from './api/client';
import { messages } from './messages';
import { decimalPlaces, formatAmount, isPositive, parseAmount } from './money';

const text = messages.salesInvoices;

// The same limits the server checks.
const maxLines = 500;
const maxDescriptionLength = 500;
const maxReferenceLength = 100;
const maxNotesLength = 500;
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
    invoice_date: z.iso.date({ error: text.invoiceDateRequired }),
    due_date: z.iso.date({ error: text.dueDateRequired }),
    customer_reference: z
      .string()
      .trim()
      .max(maxReferenceLength, { error: text.tooLong(maxReferenceLength) }),
    notes: z
      .string()
      .trim()
      .max(maxNotesLength, { error: text.tooLong(maxNotesLength) }),
    lines: z
      .array(
        z.object({
          item_id: z.string().min(1, { error: text.itemRequired }),
          description: z
            .string()
            .trim()
            .min(1, { error: text.descriptionRequired })
            .max(maxDescriptionLength, { error: text.tooLong(maxDescriptionLength) }),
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
      )
      .max(maxLines, { error: text.tooManyLines(maxLines) }),
  })
  // ISO dates compare correctly as text.
  .refine(({ invoice_date, due_date }) => due_date >= invoice_date, {
    path: ['due_date'],
    error: text.dueBeforeInvoice,
  }) satisfies z.ZodType<SalesInvoiceValues>;

const lineFields = [
  'item_id',
  'description',
  'quantity',
  'unit_price',
  'tax_code_id',
  'cost_center_id',
] as const;
type LineField = (typeof lineFields)[number];
type LinePath<Field extends LineField = LineField> = `lines.${number}.${Field}`;

/** The form path of one line field, e.g. linePath(2, 'quantity') is "lines.2.quantity". */
export function linePath<Field extends LineField>(index: number, field: Field): LinePath<Field> {
  // String(index) of an integer index is what the template type stands for.
  return `lines.${String(index)}.${field}` as LinePath<Field>;
}

/** The form path of a whole line, e.g. lineAt(2) is "lines.2". */
export function lineAt(index: number): `lines.${number}` {
  // String(index) of an integer index is what the template type stands for.
  return `lines.${String(index)}` as `lines.${number}`;
}

type FieldPath =
  'customer_id' | 'invoice_date' | 'due_date' | 'customer_reference' | 'notes' | LinePath;

/**
 * Every field the form shows a server error on, for a form with `lineCount` lines. The server
 * names a line field by its 0-based index ("lines.2.quantity"), the same path react-hook-form
 * uses. An error on `lines` as a whole has no field of its own and shows above the form.
 */
export function salesInvoiceFields(lineCount: number): FieldPath[] {
  const lines = Array.from({ length: lineCount }, (_, i) =>
    lineFields.map((field) => linePath(i, field)),
  ).flat();
  return ['customer_id', 'invoice_date', 'due_date', 'customer_reference', 'notes', ...lines];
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

/** A quantity in id-ID form with only the decimals it has: "2,5", "1". */
export function formatQuantity(quantity: string): string {
  return formatAmount(quantity, 0);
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
