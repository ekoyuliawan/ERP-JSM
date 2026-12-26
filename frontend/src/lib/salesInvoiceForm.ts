import { z } from 'zod';

import { addDays, formatDate, isBefore, isDate, requiredDate } from './dates';
import type {
  InvoiceCustomer,
  SalesInvoice,
  SalesInvoiceFormOptions,
  SalesInvoiceInput,
} from './api/client';
import { documentFields, documentLines, documentText, type Ref } from './documentForm';
import { messages } from './messages';
import { monthYear, moveMonth } from './months';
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
export const salesInvoiceSchema = z.object({
  customer_id: z.string().min(1, { error: text.customerRequired }),
  invoice_date: requiredDate(text.invoiceDateRequired),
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
      unit_price: decimalText({ required: text.priceRequired, invalid: text.priceInvalid }, false),
      tax_code_id: z.string(),
      cost_center_id: z.string(),
    }),
  ),
}) satisfies z.ZodType<SalesInvoiceValues>;

const headerFields = ['customer_id', 'invoice_date', 'customer_reference', 'notes'] as const;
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
    customer_reference: '',
    notes: '',
    lines: [emptyLine()],
  };
}

export function salesInvoiceValues(invoice: SalesInvoice): SalesInvoiceValues {
  return {
    customer_id: invoice.customer.id,
    invoice_date: invoice.invoice_date,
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
export function salesInvoiceInput(
  values: SalesInvoiceValues,
  { options, saved }: { options: SalesInvoiceFormOptions; saved: SalesInvoice | undefined },
): SalesInvoiceInput {
  const customer = options.customers.find(({ id }) => id === values.customer_id);
  return {
    customer_id: values.customer_id,
    invoice_date: values.invoice_date,
    // The schema holds both of what the due date is worked out from, so it is always known here.
    due_date: invoiceDueDate(values, customer, saved) ?? values.invoice_date,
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

/**
 * When the invoice falls due: its date plus the Net hari of the Customer's Termin pembayaran, which
 * Ajukan settles on. Without that Termin, as for a Draf whose Customer is no longer active, what
 * the Draf holds, but never before the invoice. Unknown until Customer and date are both filled in.
 */
export function invoiceDueDate(
  { customer_id, invoice_date }: Pick<SalesInvoiceValues, 'customer_id' | 'invoice_date'>,
  customer: InvoiceCustomer | undefined,
  saved: SalesInvoice | undefined,
): string | undefined {
  if (customer_id === '' || !isDate(invoice_date)) {
    return undefined;
  }
  if (customer !== undefined) {
    return addDays(invoice_date, customer.payment_term.net_days);
  }
  const held = saved?.customer.id === customer_id ? saved.due_date : invoice_date;
  return isBefore(held, invoice_date) ? invoice_date : held;
}

/** Whether `ref` can still be chosen: the form offers only what is active. */
function offers(offered: readonly { id: string }[], ref: Ref): boolean {
  return offered.some(({ id }) => id === ref.id);
}

/**
 * A new Faktur Penjualan of `day` copied from `source`: its Pelanggan, Catatan, and lines, with
 * the month named in each Deskripsi moved to that of `day`, and what is no longer active left
 * empty. `changes` and `emptied` say what was changed and left empty on the way, `untaxed` which
 * lines that leaves without PPN.
 */
export function salesInvoiceCopy(
  source: SalesInvoice,
  options: SalesInvoiceFormOptions,
  day: string,
): {
  values: SalesInvoiceValues;
  changes: string[];
  emptied: string[];
  untaxed: string | undefined;
} {
  const customer = options.customers.find(({ id }) => id === source.customer.id);
  // Each record no longer offered, with the lines that lose it.
  const lost = new Map<string, { label: string; ref: Ref; lines: number[] }>();
  const idIfOffered = (
    offered: readonly { id: string }[],
    label: string,
    ref: Ref | undefined,
    line: number,
  ) => {
    if (ref === undefined || offers(offered, ref)) {
      return ref?.id ?? '';
    }
    const entry = lost.get(ref.id) ?? { label, ref, lines: [] };
    entry.lines.push(line);
    lost.set(ref.id, entry);
    return '';
  };
  const renamed: number[] = [];
  const values = salesInvoiceValues(source);
  const lines = source.lines.map((line, index) => {
    const no = index + 1;
    const description = moveMonth(line.description, source.invoice_date, day);
    if (description !== line.description) {
      renamed.push(no);
    }
    return {
      ...(values.lines[index] ?? emptyLine()),
      item_id: idIfOffered(options.items, text.itemLabel, line.item, no),
      description,
      tax_code_id: idIfOffered(options.tax_codes, text.taxCodeLabel, line.tax_code, no),
      cost_center_id: idIfOffered(options.cost_centers, text.costCenterLabel, line.cost_center, no),
    };
  });
  const changes = [
    text.copiedDate(formatDate(day)),
    customer === undefined ? text.copiedDueUnset : text.copiedDueByTerm,
    ...(source.customer_reference === undefined
      ? []
      : [text.copiedReferenceCleared(source.customer_reference)]),
    ...(renamed.length === 0
      ? []
      : [text.copiedMonth(renamed.join(', '), monthYear(source.invoice_date), monthYear(day))]),
  ];
  // Named by kind, in the order of the form's columns.
  const kinds: string[] = [text.itemLabel, text.taxCodeLabel, text.costCenterLabel];
  const inOrder = [...lost.values()].sort(
    (a, b) => kinds.indexOf(a.label) - kinds.indexOf(b.label),
  );
  const named = (ref: Ref) => messages.documentForm.refLabel(ref.code, ref.name);
  const emptied = [
    ...(customer === undefined
      ? [text.copiedEmptiedRef(text.customerLabel, named(source.customer))]
      : []),
    ...inOrder.map(({ label, ref, lines: at }) =>
      text.copiedEmptiedLines(label, named(ref), at.join(', ')),
    ),
  ];
  const untaxed = inOrder
    .filter(({ label }) => label === text.taxCodeLabel)
    .flatMap(({ lines: at }) => at)
    .sort((a, b) => a - b);
  return {
    values: {
      ...values,
      customer_id: customer?.id ?? '',
      invoice_date: day,
      customer_reference: '',
      lines,
    },
    changes,
    emptied,
    untaxed: untaxed.length === 0 ? undefined : text.copiedUntaxed(untaxed.join(', ')),
  };
}
