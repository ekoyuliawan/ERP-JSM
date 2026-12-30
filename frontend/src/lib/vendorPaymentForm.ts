import { z } from 'zod';

import type {
  APBill,
  BillKind,
  Currency,
  OpenBill,
  VendorPayment,
  VendorPaymentInput,
} from './api/client';
import { formatDate, requiredDate } from './dates';
import {
  documentFields,
  documentLines,
  documentText,
  positiveAmount,
  typedAmount,
} from './documentForm';
import { messages } from './messages';
import {
  formatAmount,
  isPositive,
  optionalAmount,
  parseAmount,
  subtractAmounts,
  sumAmounts,
} from './money';
import { expectedTermDiscount, type DiscountedLine, termDiscountOnLeaving } from './termDiscount';

const text = messages.vendorPayments;

/**
 * An allocation as the form holds it: the bill it pays (its number and due date shown beside it)
 * and the Tunai typed, in id-ID form. No figure read from the open bills is held here, such as what
 * is left of the bill: loading them would make a saved Draf count as changed.
 */
export interface VendorPaymentLineValues {
  bill_kind: BillKind;
  /** "" on a line whose bill is not yet chosen. */
  bill_id: string;
  number: string;
  due_date: string;
  cash: string;
  /** Potongan typed, in id-ID form; "" is none. */
  discount: string;
  /** The User typed the Potongan, so the form leaves it as it is. Not saved. */
  own_discount: boolean;
}

export interface VendorPaymentValues {
  vendor_id: string;
  cash_account_id: string;
  document_date: string;
  reference: string;
  notes: string;
  /** Biaya transfer the company bears; all "" for none. */
  fee_account_id: string;
  fee_amount: string;
  fee_cost_center_id: string;
  lines: VendorPaymentLineValues[];
}

/** Whether any of the Biaya transfer is named, which makes its Akun and Nominal required. */
export function hasFee(
  values: Pick<VendorPaymentValues, 'fee_account_id' | 'fee_amount' | 'fee_cost_center_id'>,
): boolean {
  return (
    values.fee_account_id !== '' ||
    values.fee_amount.trim() !== '' ||
    values.fee_cost_center_id !== ''
  );
}

/** The draft rules the server also checks; whether a bill still owes the sum is left to Ajukan. */
export function vendorPaymentSchema(currency: Currency) {
  const line = z
    .object({
      bill_kind: z.enum(['AP_BILL', 'VENDOR_DEPOSIT', 'OPENING_PAYABLE']),
      bill_id: z.string().min(1, { error: text.billRequired }),
      number: z.string(),
      due_date: z.string(),
      cash: typedAmount(currency, text, {
        required: text.cashRequired,
        invalid: text.cashInvalid,
      }),
      discount: z.union([
        z.literal(''),
        typedAmount(currency, text, {
          required: text.discountInvalid,
          invalid: text.discountInvalid,
        }),
      ]),
      own_discount: z.boolean(),
    })
    .superRefine((value, ctx) => {
      const cash = parseAmount(value.cash);
      // A Potongan that cannot be read is told at its own field, not as a Tunai too small.
      const discount = value.discount.trim() === '' ? '0' : parseAmount(value.discount);
      if (cash !== null && discount !== null && !isPositive(cash) && !isPositive(discount)) {
        ctx.addIssue({ code: 'custom', path: ['cash'], message: text.cashPositive });
      }
    });
  return z
    .object({
      vendor_id: z.string().min(1, { error: text.vendorRequired }),
      cash_account_id: z.string().min(1, { error: text.cashAccountRequired }),
      document_date: requiredDate(text.dateRequired),
      reference: documentText('short'),
      notes: documentText('long'),
      fee_account_id: z.string(),
      fee_amount: z.string(),
      fee_cost_center_id: z.string(),
      lines: documentLines(line),
    })
    .superRefine((values, ctx) => {
      if (!hasFee(values)) {
        return;
      }
      const report = (path: keyof VendorPaymentValues, message: string) => {
        ctx.addIssue({ code: 'custom', path: [path], message });
      };
      if (values.fee_account_id === '') {
        report('fee_account_id', text.feeAccountRequired);
      }
      const fee = positiveAmount(currency, feeAmountText).safeParse(values.fee_amount);
      if (!fee.success) {
        for (const issue of fee.error.issues) {
          report('fee_amount', issue.message);
        }
      } else if (!isPositive(totalCash(values.lines))) {
        report('fee_amount', text.feeNeedsCash);
      }
    }) satisfies z.ZodType<VendorPaymentValues>;
}

const feeAmountText = {
  amountRequired: text.feeAmountRequired,
  amountInvalid: text.feeAmountInvalid,
  amountPositive: text.feeAmountPositive,
  amountDecimals: text.amountDecimals,
};

const headerFields = [
  'vendor_id',
  'document_date',
  'cash_account_id',
  'reference',
  'notes',
  'fee_account_id',
  'fee_amount',
  'fee_cost_center_id',
] as const;
const lineFields = ['bill_id', 'discount', 'cash'] as const;

/** Every field the form shows a server error on, for a form with `lineCount` lines. */
export function vendorPaymentFields(lineCount: number) {
  return documentFields(headerFields, lineFields, lineCount);
}

export function emptyVendorLine(): VendorPaymentLineValues {
  return {
    bill_kind: 'AP_BILL',
    bill_id: '',
    number: '',
    due_date: '',
    cash: '',
    discount: '',
    own_discount: false,
  };
}

/**
 * How a line names its bill. An old bill of a Saldo Awal Utang is named by its own number: the
 * document's number alone is shared by every bill it brought in.
 */
function billName(bill: { kind: BillKind; number: string; vendor_bill_number: string }): string {
  return bill.kind === 'OPENING_PAYABLE'
    ? text.oldBillName(bill.vendor_bill_number, bill.number)
    : bill.number;
}

export function newVendorPaymentValues(today: string): VendorPaymentValues {
  return {
    vendor_id: '',
    cash_account_id: '',
    document_date: today,
    reference: '',
    notes: '',
    fee_account_id: '',
    fee_amount: '',
    fee_cost_center_id: '',
    lines: [],
  };
}

/** The line of a bill, paying all that is left of it: the Potongan its Termin gives, and the rest Tunai. */
export function billLine(bill: OpenBill, minorUnit: number): VendorPaymentLineValues {
  return {
    bill_kind: bill.kind,
    bill_id: bill.id,
    number: billName(bill),
    due_date: bill.due_date,
    cash: formatAmount(subtractAmounts(bill.outstanding, bill.discount), minorUnit),
    discount: optionalAmount(bill.discount, minorUnit),
    own_discount: false,
  };
}

/** The Potongan of a line as an exact decimal; "0" while none is typed. */
export function discountOf(line: Pick<VendorPaymentLineValues, 'discount'>): string {
  return parseAmount(line.discount) ?? '0';
}

/** The line's bill as the term discount rule reads it: only its Tunai pays it besides. */
function termDiscountOf(bill: OpenBill, line: VendorPaymentLineValues): DiscountedLine {
  return { outstanding: bill.outstanding, term: bill.discount, paid: parseAmount(line.cash) };
}

/** The Potongan a line is expected to hold on its Tunai. */
export function expectedDiscount(bill: OpenBill, line: VendorPaymentLineValues): string {
  return expectedTermDiscount(termDiscountOf(bill, line));
}

/** What the form puts in a line's Potongan once its Tunai is left. */
export function discountOnLeaving(
  bill: OpenBill,
  line: VendorPaymentLineValues,
  minorUnit: number,
  noted: string,
): string | undefined {
  return termDiscountOnLeaving(termDiscountOf(bill, line), noted, line, minorUnit);
}

/** The Total Potongan the lines typed so far add up to. */
export function totalDiscount(lines: readonly VendorPaymentLineValues[]): string {
  return sumAmounts(lines.map(discountOf));
}

/** The Total Tunai the lines typed so far add up to. */
export function totalCash(lines: readonly VendorPaymentLineValues[]): string {
  return sumAmounts(lines.map(({ cash }) => parseAmount(cash) ?? '0'));
}

/** What of a Tagihan Vendor or Uang Muka Vendor a payment opened from it reads. */
export type PayableDocument = Pick<
  APBill,
  'id' | 'vendor' | 'status' | 'number' | 'draft_code' | 'posting_date' | 'settlement'
>;

/** What a payment says of the document it is opened from, by that document's kind. */
export type SourceText = typeof text.depositSource;

/** Whether a bill has something left to pay: only a posted one carries a settlement. */
export function stillPayable(bill: Pick<APBill, 'settlement'>): boolean {
  return isPositive(bill.settlement?.outstanding ?? '0');
}

/**
 * What a new Pembayaran Vendor opened from the document `bill` starts with: its Vendor, while
 * the form `offered` has it, and the bill's line while it is among the Vendor's `open` bills of
 * `today`. `notice` says what of the bill was filled in, or why it is not on it.
 */
export function vendorPaymentFrom(
  bill: PayableDocument,
  source: SourceText,
  offered: readonly { id: string }[],
  open: readonly OpenBill[],
  today: string,
  minorUnit: number,
): { values: VendorPaymentValues; notice: { filled: boolean; message: string } } {
  const known = offered.some(({ id }) => id === bill.vendor.id);
  const chosen = known ? open.find(({ id }) => id === bill.id) : undefined;
  return {
    values: {
      ...newVendorPaymentValues(today),
      vendor_id: known ? bill.vendor.id : '',
      lines: chosen === undefined ? [] : [billLine(chosen, minorUnit)],
    },
    notice:
      chosen === undefined
        ? { filled: false, message: whyLeftOut(bill, source, today) }
        : {
            filled: true,
            message: filledMessage(chosen, source, minorUnit),
          },
  };
}

function filledMessage(bill: OpenBill, source: SourceText, minorUnit: number): string {
  const outstanding = formatAmount(bill.outstanding, minorUnit);
  return isPositive(bill.discount)
    ? source.sourceFilledWithDiscount(
        bill.number,
        outstanding,
        formatAmount(bill.discount, minorUnit),
      )
    : source.sourceFilled(bill.number, outstanding);
}

/** Why the document cannot go on a Pembayaran Vendor dated `today`. */
function whyLeftOut(bill: PayableDocument, source: SourceText, today: string): string {
  const number = bill.number ?? bill.draft_code;
  if (bill.status === 'VOIDED') {
    return source.sourceVoided(number);
  }
  if (bill.status !== 'POSTED') {
    return source.sourceNotPosted(number);
  }
  if (stillPayable(bill) && bill.posting_date > today) {
    return source.sourceDatedAhead(number, formatDate(bill.posting_date));
  }
  // Also one paid off between the two reads, which still says it is owed.
  return source.sourcePaid(number);
}

export function vendorPaymentValues(document: VendorPayment): VendorPaymentValues {
  const minorUnit = document.currency.minor_unit;
  return {
    vendor_id: document.vendor.id,
    cash_account_id: document.cash_account.id,
    document_date: document.document_date,
    reference: document.reference ?? '',
    notes: document.notes ?? '',
    fee_account_id: document.fee_account?.id ?? '',
    fee_amount:
      document.fee_amount === undefined ? '' : formatAmount(document.fee_amount, minorUnit),
    fee_cost_center_id: document.fee_cost_center?.id ?? '',
    // In the order of the form's rows, which is the server's: the oldest due date first.
    lines: document.allocations
      .toSorted(
        (a, b) =>
          a.bill.due_date.localeCompare(b.bill.due_date) ||
          a.bill.number.localeCompare(b.bill.number),
      )
      .map(({ bill, cash, discount }) => ({
        bill_kind: bill.kind,
        bill_id: bill.id,
        number: billName(bill),
        due_date: bill.due_date,
        cash: formatAmount(cash, minorUnit),
        discount: optionalAmount(discount, minorUnit),
        own_discount: false,
      })),
  };
}

/** The request for values that passed the schema: amounts become exact decimal strings. */
export function vendorPaymentInput(values: VendorPaymentValues): VendorPaymentInput {
  const fee = parseAmount(values.fee_amount);
  return {
    vendor_id: values.vendor_id,
    cash_account_id: values.cash_account_id,
    document_date: values.document_date,
    ...(values.reference === '' ? {} : { reference: values.reference }),
    ...(values.notes === '' ? {} : { notes: values.notes }),
    ...(values.fee_account_id === '' ? {} : { fee_account_id: values.fee_account_id }),
    ...(fee === null ? {} : { fee_amount: fee }),
    ...(values.fee_cost_center_id === '' ? {} : { fee_cost_center_id: values.fee_cost_center_id }),
    allocations: values.lines.map((line) => ({
      bill_kind: line.bill_kind,
      bill_id: line.bill_id,
      cash: parseAmount(line.cash) ?? line.cash,
      ...(isPositive(discountOf(line)) ? { discount: discountOf(line) } : {}),
    })),
  };
}
