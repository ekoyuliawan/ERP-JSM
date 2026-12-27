import { z } from 'zod';

import type { APBill, Currency, OpenBill, VendorPayment, VendorPaymentInput } from './api/client';
import { formatDate, requiredDate } from './dates';
import { documentFields, documentLines, documentText } from './documentForm';
import { messages } from './messages';
import { decimalPlaces, formatAmount, isPositive, parseAmount, sumAmounts } from './money';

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
}

export interface VendorPaymentValues {
  vendor_id: string;
  cash_account_id: string;
  document_date: string;
  reference: string;
  notes: string;
  lines: VendorPaymentLineValues[];
}

/** The draft rules the server also checks; whether a bill still owes the Tunai is left to Ajukan. */
export function vendorPaymentSchema({ code, minor_unit }: Currency) {
  const line = z.object({
    ap_bill_id: z.string().min(1, { error: text.billRequired }),
    number: z.string(),
    due_date: z.string(),
    cash: z.string().superRefine((value, ctx) => {
      const parsed = parseAmount(value);
      if (parsed === null) {
        ctx.addIssue({
          code: 'custom',
          message: value.trim() === '' ? text.cashRequired : text.cashInvalid,
        });
      } else if (decimalPlaces(parsed) > minor_unit) {
        ctx.addIssue({ code: 'custom', message: text.amountDecimals(minor_unit, code) });
      } else if (!isPositive(parsed)) {
        ctx.addIssue({ code: 'custom', message: text.cashPositive });
      }
    }),
  });
  return z.object({
    vendor_id: z.string().min(1, { error: text.vendorRequired }),
    cash_account_id: z.string().min(1, { error: text.cashAccountRequired }),
    document_date: requiredDate(text.dateRequired),
    reference: documentText('short'),
    notes: documentText('long'),
    lines: documentLines(line),
  }) satisfies z.ZodType<VendorPaymentValues>;
}

const headerFields = [
  'vendor_id',
  'document_date',
  'cash_account_id',
  'reference',
  'notes',
] as const;
const lineFields = ['ap_bill_id', 'cash'] as const;

/** Every field the form shows a server error on, for a form with `lineCount` lines. */
export function vendorPaymentFields(lineCount: number) {
  return documentFields(headerFields, lineFields, lineCount);
}

export function emptyVendorLine(): VendorPaymentLineValues {
  return { ap_bill_id: '', number: '', due_date: '', cash: '' };
}

export function newVendorPaymentValues(today: string): VendorPaymentValues {
  return {
    vendor_id: '',
    cash_account_id: '',
    document_date: today,
    reference: '',
    notes: '',
    lines: [],
  };
}

/** The line of a bill, paying all that is left of it. */
export function billLine(bill: OpenBill, minorUnit: number): VendorPaymentLineValues {
  return {
    ap_bill_id: bill.id,
    number: bill.number,
    due_date: bill.due_date,
    cash: formatAmount(bill.outstanding, minorUnit),
  };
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
            message: text.sourceFilled(chosen.number, formatAmount(chosen.outstanding, minorUnit)),
          },
  };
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
    lines: document.allocations.map(({ bill, cash }) => ({
      ap_bill_id: bill.id,
      number: bill.number,
      due_date: bill.due_date,
      cash: formatAmount(cash, minorUnit),
    })),
  };
}

/** The request for values that passed the schema: amounts become exact decimal strings. */
export function vendorPaymentInput(values: VendorPaymentValues): VendorPaymentInput {
  return {
    vendor_id: values.vendor_id,
    cash_account_id: values.cash_account_id,
    document_date: values.document_date,
    ...(values.reference === '' ? {} : { reference: values.reference }),
    ...(values.notes === '' ? {} : { notes: values.notes }),
    allocations: values.lines.map((line) => ({
      ap_bill_id: line.ap_bill_id,
      cash: parseAmount(line.cash) ?? line.cash,
    })),
  };
}
