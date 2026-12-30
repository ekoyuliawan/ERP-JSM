import { z } from 'zod';

import { formatDate, requiredDate } from './dates';
import type {
  CustomerPayment,
  CustomerPaymentInput,
  Currency,
  InvoiceKind,
  OpenInvoice,
  SalesInvoice,
} from './api/client';
import { documentFields, documentLines, documentText, typedAmount } from './documentForm';
import { messages } from './messages';
import {
  compareAmounts,
  formatAmount,
  isPositive,
  optionalAmount,
  parseAmount,
  subtractAmounts,
  sumAmounts,
} from './money';

const text = messages.customerPayments;

/**
 * An allocation as the form holds it: the invoice it settles (its number and due date shown beside
 * it) and the amounts typed, in id-ID form. No figure read from the open invoices is held here,
 * such as what is left of the invoice: loading them would make a saved Draf count as changed.
 */
export interface CustomerPaymentLineValues {
  invoice_kind: InvoiceKind;
  /** "" on a line whose invoice is not yet chosen. */
  invoice_id: string;
  number: string;
  due_date: string;
  cash: string;
  /** Diskon pelunasan typed, in id-ID form; "" is none. */
  discount: string;
  /** The User typed the Diskon pelunasan, so the form leaves it as it is. Not saved. */
  own_discount: boolean;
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

/** The draft rules the server also checks; whether the Tunai add up is left to Ajukan. */
export function customerPaymentSchema(currency: Currency) {
  const line = z
    .object({
      invoice_kind: z.enum(['SALES_INVOICE', 'CUSTOMER_DEPOSIT', 'OPENING_RECEIVABLE']),
      invoice_id: z.string().min(1, { error: text.invoiceRequired }),
      number: z.string(),
      due_date: z.string(),
      cash: typedAmount(currency, text, { required: text.cashRequired, invalid: text.cashInvalid }),
      discount: z.union([
        z.literal(''),
        typedAmount(currency, text, {
          required: text.discountRequired,
          invalid: text.discountRequired,
        }),
      ]),
      own_discount: z.boolean(),
      pph23_withheld: z.union([
        z.literal(''),
        typedAmount(currency, text, { required: text.pph23Required, invalid: text.pph23Required }),
      ]),
      credit_used: z.union([
        z.literal(''),
        typedAmount(currency, text, {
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
    cash_received: typedAmount(currency, text, {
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
const lineFields = ['invoice_id', 'discount', 'pph23_withheld', 'credit_used', 'cash'] as const;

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
    cash: '',
    discount: '',
    own_discount: false,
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

/** Whether an invoice has something left to receive: only a posted one carries a settlement. */
export function stillOwed(invoice: Pick<SalesInvoice, 'settlement'>): boolean {
  return isPositive(invoice.settlement?.outstanding ?? '0');
}

/** A Faktur Penjualan or a Uang Muka Pelanggan, as far as receiving it goes. */
export type CustomerBill = Pick<
  SalesInvoice,
  'id' | 'draft_code' | 'number' | 'status' | 'invoice_date' | 'settlement'
> & { customer: { id: string } };

/** What the form says about the bill it was opened from. */
export type CustomerBillText = typeof text.fromCustomerDeposit;

/**
 * What a new Penerimaan Pelanggan opened from `invoice`, a Faktur Penjualan or a Uang Muka
 * Pelanggan, starts with: its Pelanggan, while the form `offered` still has it, and the bill's line
 * as choosing it makes it, while it is among the Pelanggan's `open` invoices of `today`. `notice`
 * says in the words of `source` what was filled in, or why it is not.
 */
export function customerPaymentFrom(
  invoice: CustomerBill,
  source: CustomerBillText,
  offered: readonly { id: string }[],
  open: readonly OpenInvoice[],
  today: string,
  minorUnit: number,
): { values: CustomerPaymentValues; notice: { filled: boolean; message: string } } {
  const known = offered.some(({ id }) => id === invoice.customer.id);
  const chosen = known ? open.find(({ id }) => id === invoice.id) : undefined;
  return {
    values: {
      ...newCustomerPaymentValues(today),
      customer_id: known ? invoice.customer.id : '',
      lines: chosen === undefined ? [] : [chosenLine(chosen, minorUnit)],
    },
    notice:
      chosen === undefined
        ? { filled: false, message: whyLeftOut(invoice, source, today) }
        : {
            filled: true,
            message: source.sourceFilled(
              chosen.number,
              formatAmount(cashLeft(chosen, expectedDeductions(chosen)), minorUnit),
            ),
          },
  };
}

/** Why a bill cannot go on a Penerimaan Pelanggan dated `today`. */
function whyLeftOut(invoice: CustomerBill, source: CustomerBillText, today: string): string {
  const number = invoice.number ?? invoice.draft_code;
  if (invoice.status === 'VOIDED') {
    return source.sourceVoided(number);
  }
  if (invoice.status !== 'POSTED') {
    return source.sourceNotPosted(number);
  }
  if (stillOwed(invoice) && invoice.invoice_date > today) {
    return source.sourceDatedAhead(number, formatDate(invoice.invoice_date));
  }
  // Also one paid off between the two reads, which still says it is owed.
  return source.sourcePaid(number);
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
    // In the order of the form's rows, which is the server's: the oldest due date first.
    lines: document.allocations
      .toSorted(
        (a, b) =>
          a.invoice.due_date.localeCompare(b.invoice.due_date) ||
          a.invoice.number.localeCompare(b.invoice.number),
      )
      .map(({ invoice, cash, discount, pph23_withheld, credit_used }) => ({
        invoice_kind: invoice.kind,
        invoice_id: invoice.id,
        number: invoice.number,
        due_date: invoice.due_date,
        cash: formatAmount(cash, minorUnit),
        discount: optionalAmount(discount, minorUnit),
        own_discount: false,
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

/**
 * The line of an invoice as choosing it makes it: its expected Diskon pelunasan and PPh 23
 * dipotong, and no Tunai yet.
 */
export function chosenLine(invoice: OpenInvoice, minorUnit: number): CustomerPaymentLineValues {
  const { discount, withheld } = expectedDeductions(invoice);
  return {
    invoice_kind: invoice.kind,
    invoice_id: invoice.id,
    number: invoice.number,
    due_date: invoice.due_date,
    cash: '',
    discount: optionalAmount(discount, minorUnit),
    own_discount: false,
    pph23_withheld: optionalAmount(withheld, minorUnit),
    // Credit is drawn on purpose, never offered: it starts at none.
    credit_used: '',
  };
}

/** The line of an invoice as checking it makes it: chosen, with all that is left of it as Tunai. */
export function pickedLine(invoice: OpenInvoice, minorUnit: number): CustomerPaymentLineValues {
  const line = chosenLine(invoice, minorUnit);
  return {
    ...line,
    cash: formatAmount(leftAfterDeductions(invoice.outstanding, line), minorUnit),
  };
}

/** What a line settles of its invoice: its Tunai, potongan and Kredit dipakai. */
export function settledOf(line: CustomerPaymentLineValues): string {
  return sumAmounts([amountOf(line.cash), discountOf(line), withheldOf(line), creditUsedOf(line)]);
}

/** What the line's potongan and Kredit dipakai leave of `outstanding`; less than 0 when they exceed it. */
export function leftAfterDeductions(outstanding: string, line: CustomerPaymentLineValues): string {
  return [discountOf(line), withheldOf(line), creditUsedOf(line)].reduce(
    subtractAmounts,
    outstanding,
  );
}

/**
 * The Tunai of a line that follows the Tunai diterima: all of it, up to what the line's potongan
 * and Kredit dipakai leave of the invoice, the rest staying Lebih bayar. "" while none is typed.
 */
export function followingCash(
  outstanding: string,
  line: CustomerPaymentLineValues,
  cashReceived: string,
  minorUnit: number,
): string {
  const received = parseAmount(cashReceived);
  if (received === null) {
    return '';
  }
  const left = leftAfterDeductions(outstanding, line);
  const most = isPositive(left) ? left : '0';
  return formatAmount(compareAmounts(received, most) < 0 ? received : most, minorUnit);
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

/**
 * Whether the line's Tunai, PPh 23 dipotong and Kredit dipakai fall short of (< 0), meet (0) or
 * pass (> 0) what `discount` leaves of the invoice: only a payment that reaches it pays the invoice
 * off and so earns the discount.
 */
function paidAgainst(invoice: OpenInvoice, line: CustomerPaymentLineValues, discount: string) {
  return compareAmounts(
    sumAmounts([amountOf(line.cash), withheldOf(line), creditUsedOf(line)]),
    subtractAmounts(invoice.outstanding, discount),
  );
}

/**
 * The Diskon pelunasan a line is expected to hold: the invoice's term discount, or "0" while its
 * amounts do not pay the invoice off. A line with no Tunai typed yet is not judged.
 */
export function expectedDiscount(invoice: OpenInvoice, line: CustomerPaymentLineValues): string {
  const { discount } = expectedDeductions(invoice);
  return parseAmount(line.cash) !== null && paidAgainst(invoice, line, discount) < 0
    ? '0'
    : discount;
}

/**
 * What the form puts in a line's Diskon pelunasan once one of the amounts it turns on is left:
 * emptied when they fall short and it still holds the term discount, filled again when they meet it
 * exactly. Undefined leaves it, as it always does one the User typed. `cashReceived` is given for
 * a line whose Tunai follows the Tunai diterima, which is judged with the Tunai the discount would
 * give it.
 */
export function discountOnLeaving(
  invoice: OpenInvoice,
  line: CustomerPaymentLineValues,
  minorUnit: number,
  cashReceived?: string,
): string | undefined {
  const { discount } = expectedDeductions(invoice);
  if (line.own_discount || !isPositive(discount)) {
    return undefined;
  }
  const filled = formatAmount(discount, minorUnit);
  const cash =
    cashReceived === undefined
      ? line.cash
      : followingCash(invoice.outstanding, { ...line, discount: filled }, cashReceived, minorUnit);
  if (parseAmount(cash) === null) {
    return undefined;
  }
  const paid = paidAgainst(invoice, { ...line, cash }, discount);
  if (paid < 0) {
    return line.discount !== '' && compareAmounts(discountOf(line), discount) === 0
      ? ''
      : undefined;
  }
  return paid === 0 && line.discount === '' ? filled : undefined;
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
 * dipotong starts as what is left of the invoice's estimate, and the Tunai settle the rest. The one
 * the Tunai only pay in part takes no Diskon pelunasan.
 */
export function linesForOpenInvoices(
  open: readonly OpenInvoice[],
  cashReceived: string,
  minorUnit: number,
): CustomerPaymentLineValues[] {
  const typed = parseAmount(cashReceived);
  if (typed === null) {
    return open.map((invoice) => {
      const cash = cashLeft(invoice, expectedDeductions(invoice));
      return { ...chosenLine(invoice, minorUnit), cash: formatAmount(cash, minorUnit) };
    });
  }
  let left = typed;
  const lines: CustomerPaymentLineValues[] = [];
  for (const invoice of open) {
    if (!isPositive(left)) {
      break;
    }
    const fullCash = cashLeft(invoice, expectedDeductions(invoice));
    const inPart = compareAmounts(left, fullCash) < 0;
    const cash = inPart ? left : fullCash;
    lines.push({
      ...chosenLine(invoice, minorUnit),
      ...(inPart && { discount: '' }),
      cash: formatAmount(cash, minorUnit),
    });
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

/** Σ of what the lines typed so far settle. */
export function settledTotal(lines: readonly CustomerPaymentLineValues[]): string {
  return sumAmounts(lines.map(settledOf));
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
