import { z } from 'zod';

import {
  addDays,
  formatDate,
  isBefore,
  isDate,
  monthRange,
  optionalDate,
  requiredDate,
} from './dates';
import type {
  Currency,
  InvoiceCustomer,
  SalesInvoice,
  SalesInvoiceFormOptions,
  SalesInvoiceInput,
  VATCollector,
} from './api/client';
import {
  documentFields,
  documentLines,
  documentText,
  isBlankLine,
  isIncompleteLine,
  positiveAmount,
  type PricedLineValues,
  pricedLineRules,
  type Ref,
} from './documentForm';
import { documentTotals, previewLine, taxRuleOf } from './lineTax';
import { messages } from './messages';
import { monthSpan, monthsBetween, monthYear, type MonthMove, moveMonths } from './months';
import { formatAmount, formatQuantity, isPositive, parseAmount } from './money';
import { depositsCollected, filledVatCollected } from './vatCollector';

const text = messages.salesInvoices;

/** How the estimate of a withholding Customer's PPh 23 is labelled, on the form and the invoice. */
export const estimatedPph23Caption = {
  id: 'sales-invoice-estimated-pph23',
  label: text.estimatedPph23Label,
};

/** What a Uang Muka holds of who pays its PPN; null on one without PPN. */
export function depositCollected(deposit: {
  ppn_amount: string;
  ppn_collected_by_customer: boolean;
}): boolean | null {
  return isPositive(deposit.ppn_amount) ? deposit.ppn_collected_by_customer : null;
}

/** A line as the form holds it: numbers as typed (id-ID), an unchosen id as "". */
export interface SalesInvoiceLineValues extends PricedLineValues {
  item_id: string;
}

/** A Uang Muka Pelanggan the invoice deducts, as the form holds it. */
export interface SalesInvoiceDepositValues {
  customer_deposit_id: string;
  amount: string;
  /** Whether the Pelanggan collects the deposit's PPN; null on a deposit without PPN. */
  ppn_collected_by_customer: boolean | null;
}

export interface SalesInvoiceValues {
  customer_id: string;
  invoice_date: string;
  customer_reference: string;
  /** Hal. */
  subject: string;
  /** The months of the Periode jasa as API dates, empty while not given; one month has no end. */
  service_period_from: string;
  service_period_to: string;
  notes: string;
  lines: SalesInvoiceLineValues[];
  deposits: SalesInvoiceDepositValues[];
  /** PPN dipungut Pelanggan as the User chose it; null follows the limit of the Pelanggan. */
  ppn_collected_by_customer: boolean | null;
}

/**
 * The draft rules the server also checks, so most mistakes show before saving. `currency` is what
 * a deducted Nominal may hold.
 */
export function salesInvoiceSchema(currency: Currency) {
  const serviceMonth = optionalDate(text.servicePeriodUnreadable);
  const fields = z.object({
    customer_id: z.string().min(1, { error: text.customerRequired }),
    invoice_date: requiredDate(text.invoiceDateRequired),
    customer_reference: documentText('short'),
    subject: documentText('short'),
    service_period_from: serviceMonth,
    service_period_to: serviceMonth,
    notes: documentText('long'),
    lines: documentLines(
      z.object({
        item_id: z.string(),
        ...pricedLineRules(text, { partial: true }),
      }),
    ),
    deposits: z.array(
      z.object({
        customer_deposit_id: z.string(),
        amount: positiveAmount(currency, text),
        ppn_collected_by_customer: z.boolean().nullable(),
      }),
    ),
    ppn_collected_by_customer: z.boolean().nullable(),
  }) satisfies z.ZodType<SalesInvoiceValues>;
  return fields.superRefine(({ service_period_from: from, service_period_to: to }, ctx) => {
    if (from === '' && isDate(to)) {
      ctx.addIssue({
        code: 'custom',
        path: ['service_period_from'],
        message: text.servicePeriodFromRequired,
      });
    } else if (isBefore(to, from)) {
      ctx.addIssue({
        code: 'custom',
        path: ['service_period_to'],
        message: text.servicePeriodOrder,
      });
    }
  });
}

const headerFields = [
  'customer_id',
  'invoice_date',
  'customer_reference',
  'subject',
  'service_period_from',
  'service_period_to',
  'notes',
  'ppn_collected_by_customer',
] as const;
const lineFields = [
  'item_id',
  'description',
  'quantity',
  'unit_price',
  'tax_code_id',
  'cost_center_id',
] as const;

/**
 * Every field the form shows a server error on, for a form with `lineCount` lines and
 * `depositCount` deposits.
 */
export function salesInvoiceFields(lineCount: number, depositCount: number) {
  const deposits = Array.from({ length: depositCount }, (_, i) => depositAmountPath(i));
  return [...documentFields(headerFields, lineFields, lineCount), ...deposits];
}

/** What a line needs to be complete, and so to be counted and submitted. */
const requiredLineFields = ['item_id', 'description', 'quantity', 'unit_price'] as const;

export function isIncompleteSalesLine(line: SalesInvoiceLineValues): boolean {
  return isIncompleteLine({ ...line }, requiredLineFields);
}

/** Whether `line` is one the invoice counts: filled in with all it needs. */
export function isCompleteSalesLine(line: SalesInvoiceLineValues): boolean {
  return requiredLineFields.every((field) => line[field].trim() !== '');
}

export function depositAmountPath(index: number): `deposits.${number}.amount` {
  // String(index) of an integer index is what the template type stands for.
  return `deposits.${String(index)}.amount` as `deposits.${number}.amount`;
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
    subject: '',
    service_period_from: '',
    service_period_to: '',
    notes: '',
    lines: [emptyLine()],
    deposits: [],
    ppn_collected_by_customer: null,
  };
}

/**
 * The kind of Pemungut PPN the form goes by: the Pelanggan's now or, for one no longer offered,
 * what the Draf was read with.
 */
export function invoiceVatCollector(
  customerId: string,
  customer: InvoiceCustomer | undefined,
  saved: Pick<SalesInvoice, 'customer' | 'vat_collector'> | undefined,
): VATCollector {
  return (
    customer?.vat_collector ?? (saved?.customer.id === customerId ? saved.vat_collector : 'NONE')
  );
}

export function salesInvoiceValues(invoice: SalesInvoice): SalesInvoiceValues {
  const deposits = invoice.deposits.map((deposit) => ({
    customer_deposit_id: deposit.customer_deposit_id,
    amount: formatAmount(deposit.amount, invoice.currency.minor_unit),
    ppn_collected_by_customer: depositCollected(deposit),
  }));
  // A Draf whose stored choice differs from the fill-in was chosen by the User.
  const filled = filledVatCollected(
    invoice.vat_collector,
    { ...invoice, totalPpn: invoice.total_ppn },
    depositsCollected(deposits),
  );
  return {
    customer_id: invoice.customer.id,
    invoice_date: invoice.invoice_date,
    customer_reference: invoice.customer_reference ?? '',
    subject: invoice.subject ?? '',
    service_period_from: invoice.service_period_from ?? '',
    // One month is its start alone, so that moving the start leaves no end behind it.
    service_period_to:
      invoice.service_period_to === invoice.service_period_from
        ? ''
        : (invoice.service_period_to ?? ''),
    notes: invoice.notes ?? '',
    lines: invoice.lines.map((line) => ({
      item_id: line.item?.id ?? '',
      description: line.description,
      quantity: line.quantity === undefined ? '' : formatQuantity(line.quantity),
      unit_price:
        line.unit_price === undefined
          ? ''
          : formatAmount(line.unit_price, invoice.currency.minor_unit),
      tax_code_id: line.tax_code?.id ?? '',
      cost_center_id: line.cost_center?.id ?? '',
    })),
    deposits,
    ppn_collected_by_customer:
      invoice.ppn_collected_by_customer === filled ? null : invoice.ppn_collected_by_customer,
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
    // The server keeps it false on an invoice without PPN.
    ppn_collected_by_customer:
      values.ppn_collected_by_customer ??
      filledVatCollected(
        invoiceVatCollector(values.customer_id, customer, saved),
        draftFigures(values.lines, options),
        depositsCollected(values.deposits),
      ),
    // The schema holds both of what the due date is worked out from, so it is always known here.
    due_date: invoiceDueDate(values, customer, saved) ?? values.invoice_date,
    ...(values.customer_reference === '' ? {} : { customer_reference: values.customer_reference }),
    ...(values.subject === '' ? {} : { subject: values.subject }),
    ...(values.service_period_from === ''
      ? {}
      : { service_period_from: values.service_period_from }),
    ...(values.service_period_to === '' ? {} : { service_period_to: values.service_period_to }),
    ...(values.notes === '' ? {} : { notes: values.notes }),
    lines: values.lines
      .filter((line) => !isBlankLine(line))
      .map((line) => ({
        ...(line.item_id === '' ? {} : { item_id: line.item_id }),
        ...(line.description === '' ? {} : { description: line.description }),
        ...(line.quantity.trim() === ''
          ? {}
          : { quantity: parseAmount(line.quantity) ?? line.quantity }),
        ...(line.unit_price.trim() === ''
          ? {}
          : { unit_price: parseAmount(line.unit_price) ?? line.unit_price }),
        ...(line.tax_code_id === '' ? {} : { tax_code_id: line.tax_code_id }),
        ...(line.cost_center_id === '' ? {} : { cost_center_id: line.cost_center_id }),
      })),
    ...(values.deposits.length === 0
      ? {}
      : {
          deposits: values.deposits.map((deposit) => ({
            customer_deposit_id: deposit.customer_deposit_id,
            amount: parseAmount(deposit.amount) ?? deposit.amount,
          })),
        }),
  };
}

/** Subtotal and Total of `lines` as the server will work them out. */
function draftFigures(
  lines: readonly SalesInvoiceLineValues[],
  { tax_codes, currency }: SalesInvoiceFormOptions,
) {
  const rules = new Map(tax_codes.map((taxCode) => [taxCode.id, taxRuleOf(taxCode)]));
  return documentTotals(
    lines.map((line) =>
      isCompleteSalesLine(line)
        ? previewLine(line.quantity, line.unit_price, rules.get(line.tax_code_id) ?? null, currency)
        : null,
    ),
  );
}

/**
 * When the invoice falls due: its date plus the Net hari of the Customer's Termin pembayaran, which
 * Ajukan settles on. Without that Termin, as for a Draf whose Customer is no longer active, what
 * the Draf holds, but never before the invoice. Unknown until Customer and date are both filled in.
 */
export function invoiceDueDate(
  { customer_id, invoice_date }: Pick<SalesInvoiceValues, 'customer_id' | 'invoice_date'>,
  customer: InvoiceCustomer | undefined,
  saved: Pick<SalesInvoice, 'customer' | 'due_date'> | undefined,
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
 * The Periode jasa of a copy made on `day`, as many months after that of `source` as `day` is after
 * its date, and the months whose name moves in the copy's texts: every one of the
 * Periode jasa, or without one the month of the source's date.
 */
function copiedService(source: SalesInvoice, day: string) {
  const { service_period_from: from, service_period_to: to } = source;
  if (from === undefined || to === undefined) {
    return { named: [{ from: source.invoice_date, to: day }], period: undefined };
  }
  const months = monthsBetween(source.invoice_date, day);
  const moved = { from: monthRange(from, -months).from, to: monthRange(to, -months).from };
  return {
    // Every month of the period, since a text may list them: moving only the first and the last of
    // "Oktober, November, Desember" would write November twice.
    named: Array.from({ length: monthsBetween(from, to) + 1 }, (_, i) => {
      const month = monthRange(from, -i).from;
      return { from: month, to: monthRange(month, -months).from };
    }),
    period: { before: monthSpan(from, to), after: monthSpan(moved.from, moved.to), ...moved },
  };
}

/**
 * A new Faktur Penjualan of `day` copied from `source`: its Pelanggan, Hal, Periode jasa, Catatan,
 * and lines, with the month named in each Deskripsi, and in Hal where there is a Periode jasa,
 * moved as copiedService says, and what is no longer active left empty. `changes` and `emptied` say what was changed and left empty on the way, `untaxed` which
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
  const renamings = new Set<MonthMove>();
  const values = salesInvoiceValues(source);
  const { named: moving, period } = copiedService(source, day);
  // The rule without a Periode jasa is of the Deskripsi alone.
  const subject = moveMonths(values.subject, period === undefined ? [] : moving);
  const lines = source.lines.map((line, index) => {
    const no = index + 1;
    const { text: description, moved } = moveMonths(line.description, moving);
    if (moved.length > 0) {
      renamed.push(no);
      moved.forEach((move) => renamings.add(move));
    }
    return {
      ...(values.lines[index] ?? emptyLine()),
      item_id: idIfOffered(options.items, text.itemLabel, line.item, no),
      description,
      tax_code_id: idIfOffered(options.tax_codes, text.taxCodeLabel, line.tax_code, no),
      cost_center_id: idIfOffered(options.cost_centers, text.costCenterLabel, line.cost_center, no),
    };
  });
  const spoken = (moves: readonly MonthMove[]) =>
    moves.map(({ from, to }) => [monthYear(from), monthYear(to)] as const);
  const changes = [
    text.copiedDate(formatDate(day)),
    customer === undefined ? text.copiedDueUnset : text.copiedDueByTerm,
    ...(source.customer_reference === undefined
      ? []
      : [text.copiedReferenceCleared(source.customer_reference)]),
    ...(period === undefined || period.before === period.after
      ? []
      : [text.copiedPeriod(period.before, period.after)]),
    ...(renamed.length === 0
      ? []
      : [
          text.copiedMonth(
            renamed.join(', '),
            spoken(moving.filter((move) => renamings.has(move))),
          ),
        ]),
    ...(subject.moved.length === 0 ? [] : [text.copiedSubjectMonth(spoken(subject.moved))]),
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
      subject: subject.text,
      // One month is its start alone, as on the Draf it becomes.
      service_period_from: period?.from ?? '',
      service_period_to: period === undefined || period.to === period.from ? '' : period.to,
      lines,
      // A copy deducts nothing until the User chooses what it deducts.
      deposits: [],
      ppn_collected_by_customer: null,
    },
    changes,
    emptied,
    untaxed: untaxed.length === 0 ? undefined : text.copiedUntaxed(untaxed.join(', ')),
  };
}
