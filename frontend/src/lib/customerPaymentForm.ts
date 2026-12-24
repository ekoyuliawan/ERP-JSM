import { z } from 'zod';

import { requiredDate } from './dates';
import type {
  CustomerPayment,
  CustomerPaymentInput,
  Currency,
  InvoiceKind,
  OpenInvoice,
} from './api/client';
import { documentFields, documentLines, documentText } from './documentForm';
import { messages } from './messages';
import {
  compareAmounts,
  decimalPlaces,
  formatAmount,
  isPositive,
  optionalAmount,
  parseAmount,
  subtractAmounts,
  sumAmounts,
} from './money';

const text = messages.customerPayments;

/**
 * An allocation as the form holds it: the invoice it settles (its number and what is left of it
 * shown beside it, as read when the line was made) and the Tunai typed, in id-ID form.
 */
export interface CustomerPaymentLineValues {
  invoice_kind: InvoiceKind;
  /** "" on a line whose invoice is not yet chosen. */
  invoice_id: string;
  number: string;
  due_date: string;
  /** What was left of the invoice when the line was made; "" for a saved allocation. */
  outstanding: string;
  /** What was left of its Estimated PPh 23 when the line was made; "" for a saved allocation. */
  estimated_pph23: string;
  cash: string;
  /** Diskon pelunasan typed, in id-ID form; "" is none. */
  discount: string;
  /** PPh 23 dipotong typed, in id-ID form; "" is none. */
  pph23_withheld: string;
  /** Kredit dipakai typed, in id-ID form; "" is none. */
  credit_used: string;
}

export interface CustomerPaymentValues {
  customer_id: string;
  cash_account_id: string;
  document_date: string;
  cash_received: string;
  reference: string;
  notes: string;
  lines: CustomerPaymentLineValues[];
}

/** An amount typed in id-ID form, held to the currency's decimals. */
function typedAmount(
  { code, minor_unit }: Currency,
  messagesFor: Record<'required' | 'invalid', string>,
) {
  return z.string().superRefine((value, ctx) => {
    const parsed = parseAmount(value);
    if (parsed === null) {
      ctx.addIssue({
        code: 'custom',
        message: value.trim() === '' ? messagesFor.required : messagesFor.invalid,
      });
    } else if (decimalPlaces(parsed) > minor_unit) {
      ctx.addIssue({ code: 'custom', message: text.amountDecimals(minor_unit, code) });
    }
  });
}

/** The draft rules the server also checks; whether the Tunai add up is left to Ajukan. */
export function customerPaymentSchema(currency: Currency) {
  const line = z
    .object({
      invoice_kind: z.enum(['SALES_INVOICE', 'OPENING_RECEIVABLE']),
      invoice_id: z.string().min(1, { error: text.invoiceRequired }),
      number: z.string(),
      due_date: z.string(),
      outstanding: z.string(),
      estimated_pph23: z.string(),
      cash: typedAmount(currency, { required: text.cashRequired, invalid: text.cashInvalid }),
      discount: z.union([
        z.literal(''),
        typedAmount(currency, { required: text.discountRequired, invalid: text.discountRequired }),
      ]),
      pph23_withheld: z.union([
        z.literal(''),
        typedAmount(currency, { required: text.pph23Required, invalid: text.pph23Required }),
      ]),
      credit_used: z.union([
        z.literal(''),
        typedAmount(currency, {
          required: text.creditUsedRequired,
          invalid: text.creditUsedRequired,
        }),
      ]),
    })
    .superRefine((value, ctx) => {
      const cash = parseAmount(value.cash);
      if (
        cash !== null &&
        !isPositive(cash) &&
        withheldOf(value) === '0' &&
        discountOf(value) === '0' &&
        creditUsedOf(value) === '0'
      ) {
        ctx.addIssue({ code: 'custom', path: ['cash'], message: text.cashPositive });
      }
    });
  return z.object({
    customer_id: z.string().min(1, { error: text.customerRequired }),
    cash_account_id: z.string().min(1, { error: text.cashAccountRequired }),
    document_date: requiredDate(text.dateRequired),
    cash_received: typedAmount(currency, {
      required: text.cashReceivedRequired,
      invalid: text.cashReceivedInvalid,
    }),
    reference: documentText('short'),
    notes: documentText('long'),
    lines: documentLines(line),
  }) satisfies z.ZodType<CustomerPaymentValues>;
}

const headerFields = [
  'customer_id',
  'cash_account_id',
  'document_date',
  'cash_received',
  'reference',
  'notes',
] as const;
const lineFields = ['invoice_id', 'cash', 'discount', 'pph23_withheld', 'credit_used'] as const;

/** Every field the form shows a server error on, for a form with `lineCount` lines. */
export function customerPaymentFields(lineCount: number) {
  return documentFields(headerFields, lineFields, lineCount);
}

export function emptyLine(): CustomerPaymentLineValues {
  return {
    invoice_kind: 'SALES_INVOICE',
    invoice_id: '',
    number: '',
    due_date: '',
    outstanding: '',
    estimated_pph23: '',
    cash: '',
    discount: '',
    pph23_withheld: '',
    credit_used: '',
  };
}

export function newCustomerPaymentValues(today: string): CustomerPaymentValues {
  return {
    customer_id: '',
    cash_account_id: '',
    document_date: today,
    cash_received: '',
    reference: '',
    notes: '',
    lines: [],
  };
}

export function customerPaymentValues(document: CustomerPayment): CustomerPaymentValues {
  const minorUnit = document.currency.minor_unit;
  return {
    customer_id: document.customer.id,
    cash_account_id: document.cash_account.id,
    document_date: document.document_date,
    cash_received: formatAmount(document.cash_received, minorUnit),
    reference: document.reference ?? '',
    notes: document.notes ?? '',
    lines: document.allocations.map(({ invoice, cash, discount, pph23_withheld, credit_used }) => ({
      invoice_kind: invoice.kind,
      invoice_id: invoice.id,
      number: invoice.number,
      due_date: invoice.due_date,
      outstanding: '',
      estimated_pph23: '',
      cash: formatAmount(cash, minorUnit),
      discount: optionalAmount(discount, minorUnit),
      pph23_withheld: optionalAmount(pph23_withheld, minorUnit),
      credit_used: optionalAmount(credit_used, minorUnit),
    })),
  };
}

/** The request for values that passed the schema: amounts become exact decimal strings. */
export function customerPaymentInput(values: CustomerPaymentValues): CustomerPaymentInput {
  return {
    customer_id: values.customer_id,
    cash_account_id: values.cash_account_id,
    document_date: values.document_date,
    cash_received: parseAmount(values.cash_received) ?? values.cash_received,
    ...(values.reference === '' ? {} : { reference: values.reference }),
    ...(values.notes === '' ? {} : { notes: values.notes }),
    allocations: values.lines.map((line) => {
      const withheld = withheldOf(line);
      const discount = discountOf(line);
      const credit = creditUsedOf(line);
      return {
        invoice_kind: line.invoice_kind,
        invoice_id: line.invoice_id,
        cash: parseAmount(line.cash) ?? line.cash,
        ...(isPositive(discount) ? { discount } : {}),
        ...(isPositive(withheld) ? { pph23_withheld: withheld } : {}),
        ...(isPositive(credit) ? { credit_used: credit } : {}),
      };
    }),
  };
}

/** An amount typed in id-ID form as an exact decimal; "0" while none is typed. */
function amountOf(typed: string): string {
  return parseAmount(typed) ?? '0';
}

/** The PPh 23 dipotong of a line as an exact decimal; "0" while none is typed. */
export function withheldOf(line: Pick<CustomerPaymentLineValues, 'pph23_withheld'>): string {
  return amountOf(line.pph23_withheld);
}

/** The Diskon pelunasan of a line as an exact decimal; "0" while none is typed. */
export function discountOf(line: Pick<CustomerPaymentLineValues, 'discount'>): string {
  return amountOf(line.discount);
}

/** The Kredit dipakai of a line as an exact decimal; "0" while none is typed. */
export function creditUsedOf(line: Pick<CustomerPaymentLineValues, 'credit_used'>): string {
  return amountOf(line.credit_used);
}

/** The line's own Diskon pelunasan, PPh 23 dipotong and Tunai: the part of the invoice they settle together. */
function lineOf(
  invoice: OpenInvoice,
  cash: string,
  deductions: Deductions,
  minorUnit: number,
): CustomerPaymentLineValues {
  return {
    invoice_kind: invoice.kind,
    invoice_id: invoice.id,
    number: invoice.number,
    due_date: invoice.due_date,
    outstanding: invoice.outstanding,
    estimated_pph23: invoice.estimated_pph23,
    cash: formatAmount(cash, minorUnit),
    discount: optionalAmount(deductions.discount, minorUnit),
    pph23_withheld: optionalAmount(deductions.withheld, minorUnit),
    // Credit is drawn on purpose, never offered: it starts at none.
    credit_used: '',
  };
}

/** What an invoice is settled with besides Tunai when its line is made. */
export interface Deductions {
  discount: string;
  withheld: string;
}

/**
 * What the PPh 23 dipotong of an invoice starts as: what is left of its estimate. An invoice the
 * estimate would cover whole starts at 0, so that some Tunai is left to receive for it.
 */
export function expectedWithheld(invoice: OpenInvoice): string {
  return compareAmounts(invoice.estimated_pph23, invoice.outstanding) < 0
    ? invoice.estimated_pph23
    : '0';
}

/**
 * What the Diskon pelunasan and the PPh 23 dipotong of an invoice start as: what the server offers
 * of the first, and what is left of the estimate for the second. Together they leave some Tunai to
 * receive: a Diskon pelunasan that would take the rest of the invoice starts at 0.
 */
export function expectedDeductions(invoice: OpenInvoice): Deductions {
  const withheld = expectedWithheld(invoice);
  const leftAfterWithheld = subtractAmounts(invoice.outstanding, withheld);
  return {
    withheld,
    discount: compareAmounts(invoice.discount, leftAfterWithheld) < 0 ? invoice.discount : '0',
  };
}

/** What an invoice leaves to be received as Tunai once its deductions settle their part. */
function cashLeft(invoice: OpenInvoice, deductions: Deductions): string {
  return subtractAmounts(
    subtractAmounts(invoice.outstanding, deductions.withheld),
    deductions.discount,
  );
}

/**
 * The lines that settle `open` (oldest due date first, as the server lists them) with the Tunai
 * received: each from what is left of it until the Tunai run out, and the invoices the Tunai no
 * longer reach left out. With no Tunai typed yet, every invoice is settled in full. The PPh 23
 * dipotong starts as what is left of the invoice's estimate, and the Tunai settle the rest.
 */
export function linesForOpenInvoices(
  open: readonly OpenInvoice[],
  cashReceived: string,
  minorUnit: number,
): CustomerPaymentLineValues[] {
  const typed = parseAmount(cashReceived);
  if (typed === null) {
    return open.map((invoice) => {
      const deductions = expectedDeductions(invoice);
      return lineOf(invoice, cashLeft(invoice, deductions), deductions, minorUnit);
    });
  }
  let left = typed;
  const lines: CustomerPaymentLineValues[] = [];
  for (const invoice of open) {
    if (!isPositive(left)) {
      break;
    }
    const deductions = expectedDeductions(invoice);
    const fullCash = cashLeft(invoice, deductions);
    const cash = compareAmounts(fullCash, left) < 0 ? fullCash : left;
    lines.push(lineOf(invoice, cash, deductions, minorUnit));
    left = subtractAmounts(left, cash);
  }
  return lines;
}

/** Σ Tunai of the lines typed so far; a line not yet a valid amount counts as nothing. */
export function allocatedCash(lines: readonly CustomerPaymentLineValues[]): string {
  return sumAmounts(
    lines.flatMap((line) => {
      const amount = parseAmount(line.cash);
      return amount === null ? [] : [amount];
    }),
  );
}

/** Σ Diskon pelunasan of the lines typed so far; a line not yet a valid amount counts as nothing. */
export function discountTotal(lines: readonly CustomerPaymentLineValues[]): string {
  return sumAmounts(lines.map(discountOf));
}

/** Σ PPh 23 dipotong of the lines typed so far; a line not yet a valid amount counts as nothing. */
export function withheldTotal(lines: readonly CustomerPaymentLineValues[]): string {
  return sumAmounts(lines.map(withheldOf));
}

/** Σ Kredit dipakai of the lines typed so far; a line not yet a valid amount counts as nothing. */
export function creditUsedTotal(lines: readonly CustomerPaymentLineValues[]): string {
  return sumAmounts(lines.map(creditUsedOf));
}

/**
 * The Tunai diterima less Σ Tunai of the lines: positive, it is the overpayment (Lebih bayar) that
 * becomes Kredit Pelanggan; negative, the Tunai received do not reach the rows and Ajukan refuses.
 */
export function cashDifference(
  cashReceived: string,
  lines: readonly CustomerPaymentLineValues[],
): string {
  return subtractAmounts(parseAmount(cashReceived) ?? '0', allocatedCash(lines));
}
