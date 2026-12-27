import { z } from 'zod';

import type { APBill, APBillFormOptions, APBillInput, Currency } from './api/client';
import { addDays, isBefore, isDate, optionalDate, requiredDate } from './dates';
import {
  documentFields,
  documentLines,
  documentText,
  type PricedLineValues,
  pricedLineRules,
  positiveAmount,
} from './documentForm';
import { type PricedLine, priceLine, taxDecimals } from './lineTax';
import { messages } from './messages';
import {
  compareAmounts,
  decimalOfUnits,
  decimalPlaces,
  formatAmount,
  formatQuantity,
  isPositive,
  multiplyScaled,
  parseAmount,
  scaledOf,
  sumAmounts,
} from './money';
import { taxInvoiceNumberPattern } from './taxInvoiceForm';

const text = messages.apBills;

/** A line as the form holds it: numbers as typed (id-ID), an unchosen id as "". */
export interface APBillLineValues extends PricedLineValues {
  account_id: string;
  /** PPN and PPh 23 as the User made them; null while they follow the computation. */
  ppn_amount: string | null;
  pph23_amount: string | null;
  /** The line's value (lineValue) the User's taxes were typed against; they hold while it stays. */
  tax_basis: string;
  ppn_creditable: boolean;
}

/** A Baris pengurang as the form holds it. */
export interface APBillDeductionValues {
  account_id: string;
  description: string;
  cost_center_id: string;
  amount: string;
}

export interface APBillValues {
  vendor_id: string;
  vendor_bill_number: string;
  bill_date: string;
  posting_date: string;
  due_date: string;
  notes: string;
  /** The Vendor's Faktur Pajak: both or neither. */
  tax_invoice_number: string;
  tax_invoice_date: string;
  lines: APBillLineValues[];
  deductions: APBillDeductionValues[];
}

/** What the User made of a tax, as a canonical decimal; null while it follows the computation. */
export function typedTax(value: string | null): string | null {
  return value === null ? null : parseAmount(value);
}

type TaxedLine = Pick<
  APBillLineValues,
  'quantity' | 'unit_price' | 'ppn_amount' | 'pph23_amount' | 'tax_basis'
>;

/** Kuantitas × Harga satuan, exactly; "" while either is not a number. */
export function lineValue({ quantity, unit_price }: Pick<TaxedLine, 'quantity' | 'unit_price'>) {
  const q = parseAmount(quantity);
  const p = parseAmount(unit_price);
  if (q === null || p === null) {
    return '';
  }
  const product = multiplyScaled(scaledOf(q), scaledOf(p));
  return decimalOfUnits(product.units, product.scale);
}

/**
 * What the User typed for a tax, while the line is still worth what it was typed against; null
 * otherwise, and the computation holds.
 */
export function heldTax(line: TaxedLine, field: 'ppn_amount' | 'pph23_amount'): string | null {
  return line.tax_basis === lineValue(line) ? line[field] : null;
}

/** The line's taxes as the bill will hold them: the User's where changed, `computed` otherwise. */
export function withTypedTaxes(computed: PricedLine, line: TaxedLine): PricedLine {
  return {
    ...computed,
    ppn: typedTax(heldTax(line, 'ppn_amount')) ?? computed.ppn,
    pph23: typedTax(heldTax(line, 'pph23_amount')) ?? computed.pph23,
  };
}

/** Σ Nominal of the deductions typed so far. */
export function totalDeductions(deductions: readonly Pick<APBillDeductionValues, 'amount'>[]) {
  return sumAmounts(deductions.map(({ amount }) => parseAmount(amount) ?? '0'));
}

/**
 * The draft rules the server also checks, so most mistakes show before saving. `options` says who
 * is not PKP and which Kode Pajak bears PPN; `currency` what a tax and a Nominal may hold.
 */
export function apBillSchema(
  { vendors, tax_codes }: Pick<APBillFormOptions, 'vendors' | 'tax_codes'>,
  currency: Currency,
) {
  const notPkp = new Set(vendors.filter((v) => !v.is_pkp).map((v) => v.id));
  const withPpn = new Set(tax_codes.filter((t) => isPositive(t.ppn_rate)).map((t) => t.id));
  const decimals = taxDecimals(currency);
  return z
    .object({
      vendor_id: z.string().min(1, { error: text.vendorRequired }),
      vendor_bill_number: documentText('short', text.billNumberRequired),
      bill_date: requiredDate(text.billDateRequired),
      posting_date: requiredDate(text.postingDateRequired),
      due_date: requiredDate(text.dueDateRequired),
      notes: documentText('long'),
      tax_invoice_number: z.string().trim(),
      tax_invoice_date: optionalDate(),
      lines: documentLines(
        z.object({
          account_id: z.string().min(1, { error: text.accountRequired }),
          ...pricedLineRules(text),
          ppn_amount: z.string().nullable(),
          pph23_amount: z.string().nullable(),
          tax_basis: z.string(),
          ppn_creditable: z.boolean(),
        }),
      ),
      deductions: documentLines(
        z.object({
          account_id: z.string().min(1, { error: text.accountRequired }),
          description: documentText('long', text.descriptionRequired),
          cost_center_id: z.string(),
          amount: positiveAmount(currency, text),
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
      const refuseTaxInvoice = (field: 'number' | 'date', message: string) => {
        ctx.addIssue({ code: 'custom', path: [`tax_invoice_${field}`], message });
      };
      if (values.tax_invoice_number === '') {
        if (values.tax_invoice_date !== '') {
          refuseTaxInvoice('number', text.taxInvoiceNumberRequired);
        }
      } else {
        if (!taxInvoiceNumberPattern.test(values.tax_invoice_number)) {
          refuseTaxInvoice('number', text.taxInvoiceNumberInvalid);
        }
        if (values.tax_invoice_date === '') {
          refuseTaxInvoice('date', text.taxInvoiceDateRequired);
        }
      }
      values.lines.forEach((line, index) => {
        // A tax the line's value has left behind shows as worked out, so it is not checked.
        for (const field of ['ppn_amount', 'pph23_amount'] as const) {
          const typed = heldTax(line, field);
          if (typed === null || typed.trim() === '') {
            continue;
          }
          const refuse = (message: string) => {
            ctx.addIssue({ code: 'custom', path: ['lines', index, field], message });
          };
          const parsed = parseAmount(typed);
          if (parsed === null) {
            refuse(text.taxInvalid);
          } else if (decimalPlaces(parsed) > decimals) {
            refuse(decimals === 0 ? text.taxWholeUnit : text.tooManyDecimals(decimals));
          } else if (field === 'pph23_amount') {
            const quantity = parseAmount(line.quantity);
            const price = parseAmount(line.unit_price);
            if (
              quantity !== null &&
              price !== null &&
              compareAmounts(parsed, priceLine(quantity, price, null, currency).amount) > 0
            ) {
              refuse(text.pph23OverLine);
            }
          }
        }
      });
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
  'tax_invoice_number',
  'tax_invoice_date',
] as const;
const lineFields = [
  'account_id',
  'description',
  'quantity',
  'unit_price',
  'tax_code_id',
  'cost_center_id',
  'ppn_amount',
  'pph23_amount',
] as const;
const deductionFields = ['account_id', 'description', 'cost_center_id', 'amount'] as const;

/**
 * Every field the form shows a server error on, for a form with `lineCount` lines and
 * `deductionCount` deductions.
 */
export function apBillFields(lineCount: number, deductionCount: number) {
  const deductions = Array.from({ length: deductionCount }, (_, i) =>
    deductionFields.map((field) => deductionPath(i, field)),
  ).flat();
  return [...documentFields(headerFields, lineFields, lineCount), ...deductions];
}

export function deductionPath<Field extends keyof APBillDeductionValues>(
  index: number,
  field: Field,
): `deductions.${number}.${Field}` {
  // String(index) of an integer index is what the template type stands for.
  return `deductions.${String(index)}.${field}` as `deductions.${number}.${Field}`;
}

export function emptyDeduction(): APBillDeductionValues {
  return { account_id: '', description: '', cost_center_id: '', amount: '' };
}

export function emptyLine(): APBillLineValues {
  return {
    account_id: '',
    description: '',
    quantity: '',
    unit_price: '',
    tax_code_id: '',
    cost_center_id: '',
    ppn_amount: null,
    pph23_amount: null,
    tax_basis: '',
    ppn_creditable: true,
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
    tax_invoice_number: '',
    tax_invoice_date: '',
    lines: [emptyLine()],
    deductions: [],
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
    tax_invoice_number: bill.tax_invoice?.number ?? '',
    tax_invoice_date: bill.tax_invoice?.date ?? '',
    lines: bill.lines.map((line) => ({
      account_id: line.account.id,
      description: line.description,
      quantity: formatQuantity(line.quantity),
      unit_price: formatAmount(line.unit_price, bill.currency.minor_unit),
      tax_code_id: line.tax_code?.id ?? '',
      cost_center_id: line.cost_center?.id ?? '',
      ppn_amount: line.ppn_overridden
        ? formatAmount(line.ppn_amount, bill.currency.minor_unit)
        : null,
      pph23_amount: line.pph23_overridden
        ? formatAmount(line.pph23_amount, bill.currency.minor_unit)
        : null,
      tax_basis: lineValue({
        quantity: formatQuantity(line.quantity),
        unit_price: formatAmount(line.unit_price, bill.currency.minor_unit),
      }),
      ppn_creditable: line.ppn_creditable,
    })),
    deductions: bill.deductions.map((deduction) => ({
      account_id: deduction.account.id,
      description: deduction.description,
      cost_center_id: deduction.cost_center?.id ?? '',
      amount: formatAmount(deduction.amount, bill.currency.minor_unit),
    })),
  };
}

/** The taxes of a line the User changed, as the request names them. */
function changedTaxes(line: TaxedLine) {
  const ppn = typedTax(heldTax(line, 'ppn_amount'));
  const pph23 = typedTax(heldTax(line, 'pph23_amount'));
  return {
    ...(ppn === null ? {} : { ppn_amount: ppn }),
    ...(pph23 === null ? {} : { pph23_amount: pph23 }),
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
    ...(values.tax_invoice_number === '' ? {} : { tax_invoice_number: values.tax_invoice_number }),
    ...(values.tax_invoice_date === '' ? {} : { tax_invoice_date: values.tax_invoice_date }),
    lines: values.lines.map((line) => ({
      account_id: line.account_id,
      description: line.description,
      quantity: parseAmount(line.quantity) ?? line.quantity,
      unit_price: parseAmount(line.unit_price) ?? line.unit_price,
      ...(line.tax_code_id === '' ? {} : { tax_code_id: line.tax_code_id }),
      ...(line.cost_center_id === '' ? {} : { cost_center_id: line.cost_center_id }),
      ...changedTaxes(line),
      ...(line.ppn_creditable ? {} : { ppn_creditable: false }),
    })),
    ...(values.deductions.length === 0
      ? {}
      : {
          deductions: values.deductions.map((deduction) => ({
            account_id: deduction.account_id,
            description: deduction.description,
            amount: parseAmount(deduction.amount) ?? deduction.amount,
            ...(deduction.cost_center_id === ''
              ? {}
              : { cost_center_id: deduction.cost_center_id }),
          })),
        }),
  };
}

/** What of a Vendor says when its bills fall due. */
interface DueTerm {
  payment_term: { net_days: number };
}

/** The Jatuh tempo the Vendor's Termin gives a bill of `billDate`; unknown until both are known. */
export function termDueDate(vendor: DueTerm | undefined, billDate: string): string | undefined {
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
  vendor: DueTerm | undefined,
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
