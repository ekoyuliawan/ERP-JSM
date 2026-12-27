import { z } from 'zod';

import type { APBill, APBillFormOptions, APBillInput, BillableVendor } from './api/client';
import { addDays, isBefore, isDate, requiredDate } from './dates';
import { documentFields, documentLines, documentText } from './documentForm';
import { messages } from './messages';
import { decimalPlaces, formatAmount, formatQuantity, isPositive, parseAmount } from './money';

const text = messages.apBills;

/** Quantities and unit prices are Decimal4. */
const maxDecimals = 4;

/** A line as the form holds it: numbers as typed (id-ID), an unchosen id as "". */
export interface APBillLineValues {
  account_id: string;
  description: string;
  quantity: string;
  unit_price: string;
  tax_code_id: string;
  cost_center_id: string;
}

export interface APBillValues {
  vendor_id: string;
  vendor_bill_number: string;
  bill_date: string;
  posting_date: string;
  due_date: string;
  notes: string;
  lines: APBillLineValues[];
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

/**
 * The draft rules the server also checks, so most mistakes show before saving. `options` says who
 * is not PKP and which Kode Pajak bears PPN.
 */
export function apBillSchema({
  vendors,
  tax_codes,
}: Pick<APBillFormOptions, 'vendors' | 'tax_codes'>) {
  const notPkp = new Set(vendors.filter((v) => !v.is_pkp).map((v) => v.id));
  const withPpn = new Set(tax_codes.filter((t) => isPositive(t.ppn_rate)).map((t) => t.id));
  return z
    .object({
      vendor_id: z.string().min(1, { error: text.vendorRequired }),
      vendor_bill_number: documentText('short', text.billNumberRequired),
      bill_date: requiredDate(text.billDateRequired),
      posting_date: requiredDate(text.postingDateRequired),
      due_date: requiredDate(text.dueDateRequired),
      notes: documentText('long'),
      lines: documentLines(
        z.object({
          account_id: z.string().min(1, { error: text.accountRequired }),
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
    .superRefine((values, ctx) => {
      if (isBefore(values.posting_date, values.bill_date)) {
        ctx.addIssue({ code: 'custom', path: ['posting_date'], message: text.postingBeforeBill });
      }
      if (isBefore(values.due_date, values.bill_date)) {
        ctx.addIssue({ code: 'custom', path: ['due_date'], message: text.dueBeforeBill });
      }
      if (notPkp.has(values.vendor_id)) {
        values.lines.forEach((line, index) => {
          if (withPpn.has(line.tax_code_id)) {
            ctx.addIssue({
              code: 'custom',
              path: ['lines', index, 'tax_code_id'],
              message: text.notPkpTax,
            });
          }
        });
      }
    }) satisfies z.ZodType<APBillValues>;
}

const headerFields = [
  'vendor_id',
  'vendor_bill_number',
  'bill_date',
  'posting_date',
  'due_date',
  'notes',
] as const;
const lineFields = [
  'account_id',
  'description',
  'quantity',
  'unit_price',
  'tax_code_id',
  'cost_center_id',
] as const;

/** Every field the form shows a server error on, for a form with `lineCount` lines. */
export function apBillFields(lineCount: number) {
  return documentFields(headerFields, lineFields, lineCount);
}

export function emptyLine(): APBillLineValues {
  return {
    account_id: '',
    description: '',
    quantity: '',
    unit_price: '',
    tax_code_id: '',
    cost_center_id: '',
  };
}

/** A new bill is dated today, its Jatuh tempo left for the Vendor's Termin to fill. */
export function newAPBillValues(today: string): APBillValues {
  return {
    vendor_id: '',
    vendor_bill_number: '',
    bill_date: today,
    posting_date: today,
    due_date: '',
    notes: '',
    lines: [emptyLine()],
  };
}

export function apBillValues(bill: APBill): APBillValues {
  return {
    vendor_id: bill.vendor.id,
    vendor_bill_number: bill.vendor_bill_number,
    bill_date: bill.bill_date,
    posting_date: bill.posting_date,
    due_date: bill.due_date,
    notes: bill.notes ?? '',
    lines: bill.lines.map((line) => ({
      account_id: line.account.id,
      description: line.description,
      quantity: formatQuantity(line.quantity),
      unit_price: formatAmount(line.unit_price, bill.currency.minor_unit),
      tax_code_id: line.tax_code?.id ?? '',
      cost_center_id: line.cost_center?.id ?? '',
    })),
  };
}

/** The request for values that passed the schema: numbers become exact decimal strings. */
export function apBillInput(values: APBillValues): APBillInput {
  return {
    vendor_id: values.vendor_id,
    vendor_bill_number: values.vendor_bill_number,
    bill_date: values.bill_date,
    posting_date: values.posting_date,
    due_date: values.due_date,
    ...(values.notes === '' ? {} : { notes: values.notes }),
    lines: values.lines.map((line) => ({
      account_id: line.account_id,
      description: line.description,
      quantity: parseAmount(line.quantity) ?? line.quantity,
      unit_price: parseAmount(line.unit_price) ?? line.unit_price,
      ...(line.tax_code_id === '' ? {} : { tax_code_id: line.tax_code_id }),
      ...(line.cost_center_id === '' ? {} : { cost_center_id: line.cost_center_id }),
    })),
  };
}

/** The Jatuh tempo the Vendor's Termin gives a bill of `billDate`; unknown until both are known. */
export function termDueDate(
  vendor: BillableVendor | undefined,
  billDate: string,
): string | undefined {
  return vendor === undefined || !isDate(billDate)
    ? undefined
    : addDays(billDate, vendor.payment_term.net_days);
}

/**
 * The dates the form filled in by itself. A field that still holds what was filled in (or nothing)
 * follows the next change of Vendor or bill date; one the User typed stays.
 */
export interface FilledDates {
  posting_date: string;
  due_date: string;
}

/**
 * What to put in Tanggal pembukuan and Jatuh tempo after the Vendor or the bill date changes, with
 * what was filled in from then on.
 */
export function followBillDates(
  current: Pick<APBillValues, 'bill_date' | 'posting_date' | 'due_date'>,
  vendor: BillableVendor | undefined,
  filled: FilledDates,
): { changes: Partial<FilledDates>; filled: FilledDates } {
  const next: FilledDates = { ...filled };
  const changes: Partial<FilledDates> = {};
  const follow = (field: keyof FilledDates, value: string | undefined) => {
    if (value !== undefined && (current[field] === '' || current[field] === filled[field])) {
      changes[field] = value;
      next[field] = value;
    }
  };
  follow('posting_date', isDate(current.bill_date) ? current.bill_date : undefined);
  follow('due_date', termDueDate(vendor, current.bill_date));
  return { changes, filled: next };
}
