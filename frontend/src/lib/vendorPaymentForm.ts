import { z } from 'zod';

import type { APBill, Currency, OpenBill, VendorPayment, VendorPaymentInput } from './api/client';
import { formatDate, requiredDate } from './dates';
import { documentFields, documentLines, documentText, positiveAmount } from './documentForm';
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

const text = messages.vendorPayments;

/**
 * An allocation as the form holds it: the bill it pays (its number and due date shown beside it)
 * and the Tunai typed, in id-ID form. No figure read from the open bills is held here, such as what
 * is left of the bill: loading them would make a saved Draf count as changed.
 */
export interface VendorPaymentLineValues {
  /** "" on a line whose bill is not yet chosen. */
  ap_bill_id: string;
  number: string;
  due_date: string;
  cash: string;
  /** Potongan typed, in id-ID form; "" is none. */
  discount: string;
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

/** An amount typed in id-ID form, not negative and held to the currency's decimals. */
function typedAmount(
  { code, minor_unit }: Currency,
  messagesFor: Record<'required' | 'invalid' | 'negative', string>,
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
    } else if (compareAmounts(parsed, '0') < 0) {
      ctx.addIssue({ code: 'custom', message: messagesFor.negative });
    }
  });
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
      ap_bill_id: z.string().min(1, { error: text.billRequired }),
      number: z.string(),
      due_date: z.string(),
      cash: typedAmount(currency, {
        required: text.cashRequired,
        invalid: text.cashInvalid,
        negative: text.cashPositive,
      }),
      discount: z.union([
        z.literal(''),
        typedAmount(currency, {
          required: text.discountInvalid,
          invalid: text.discountInvalid,
          negative: text.discountNegative,
        }),
      ]),
    })
    .superRefine((value, ctx) => {
      const cash = parseAmount(value.cash);
      if (cash !== null && !isPositive(cash) && discountOf(value) === '0') {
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
const lineFields = ['ap_bill_id', 'cash', 'discount'] as const;

/** Every field the form shows a server error on, for a form with `lineCount` lines. */
export function vendorPaymentFields(lineCount: number) {
  return documentFields(headerFields, lineFields, lineCount);
}

export function emptyVendorLine(): VendorPaymentLineValues {
  return { ap_bill_id: '', number: '', due_date: '', cash: '', discount: '' };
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
    ap_bill_id: bill.id,
    number: bill.number,
    due_date: bill.due_date,
    cash: formatAmount(subtractAmounts(bill.outstanding, bill.discount), minorUnit),
    discount: optionalAmount(bill.discount, minorUnit),
  };
}

/** The Potongan of a line as an exact decimal; "0" while none is typed. */
export function discountOf(line: Pick<VendorPaymentLineValues, 'discount'>): string {
  return parseAmount(line.discount) ?? '0';
}

/** The Total Potongan the lines typed so far add up to. */
export function totalDiscount(lines: readonly VendorPaymentLineValues[]): string {
  return sumAmounts(lines.map(discountOf));
}

/** The Total Tunai the lines typed so far add up to. */
export function totalCash(lines: readonly VendorPaymentLineValues[]): string {
  return sumAmounts(lines.map(({ cash }) => parseAmount(cash) ?? '0'));
}

/** Whether a bill has something left to pay: only a posted one carries a settlement. */
export function stillPayable(bill: APBill): boolean {
  return isPositive(bill.settlement?.outstanding ?? '0');
}

/**
 * What a new Pembayaran Vendor opened from the Tagihan Vendor `bill` starts with: its Vendor, while
 * the form `offered` has it, and the bill's line while it is among the Vendor's `open` bills of
 * `today`. `notice` says what of the bill was filled in, or why it is not on it.
 */
export function vendorPaymentFrom(
  bill: APBill,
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
        ? { filled: false, message: whyLeftOut(bill, today) }
        : {
            filled: true,
            message: filledMessage(chosen, minorUnit),
          },
  };
}

function filledMessage(bill: OpenBill, minorUnit: number): string {
  const outstanding = formatAmount(bill.outstanding, minorUnit);
  return isPositive(bill.discount)
    ? text.sourceFilledWithDiscount(
        bill.number,
        outstanding,
        formatAmount(bill.discount, minorUnit),
      )
    : text.sourceFilled(bill.number, outstanding);
}

/** Why a Tagihan Vendor cannot go on a Pembayaran Vendor dated `today`. */
function whyLeftOut(bill: APBill, today: string): string {
  const number = bill.number ?? bill.draft_code;
  if (bill.status === 'VOIDED') {
    return text.sourceVoided(number);
  }
  if (bill.status !== 'POSTED') {
    return text.sourceNotPosted(number);
  }
  if (stillPayable(bill) && bill.posting_date > today) {
    return text.sourceDatedAhead(number, formatDate(bill.posting_date));
  }
  // Also one paid off between the two reads, which still says it is owed.
  return text.sourcePaid(number);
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
    lines: document.allocations.map(({ bill, cash, discount }) => ({
      ap_bill_id: bill.id,
      number: bill.number,
      due_date: bill.due_date,
      cash: formatAmount(cash, minorUnit),
      discount: optionalAmount(discount, minorUnit),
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
      ap_bill_id: line.ap_bill_id,
      cash: parseAmount(line.cash) ?? line.cash,
      ...(isPositive(discountOf(line)) ? { discount: discountOf(line) } : {}),
    })),
  };
}
