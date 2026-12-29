import type { Control, FieldValues, UseFormReturn } from 'react-hook-form';
import { z } from 'zod';

import type { APBill, APBillFormOptions, Currency, InvoiceTaxCode } from './api/client';
import { addDays, isBefore, isDate, optionalDate, requiredDate } from './dates';
import { documentText, linePath } from './documentForm';
import {
  type PricedLine,
  forPayee,
  previewLine,
  priceLine,
  taxDecimals,
  taxRuleOf,
} from './lineTax';
import { messages } from './messages';
import {
  compareAmounts,
  decimalOfUnits,
  decimalPlaces,
  isPositive,
  multiplyScaled,
  parseAmount,
  scaledOf,
} from './money';
import {
  asksFirstDate,
  firstDateProblem,
  isPengganti,
  taxInvoiceNumberPattern,
} from './taxInvoiceForm';

// What a Tagihan Vendor and a Uang Muka Vendor share (ADR 0021): the header of the Vendor's own
// bill, and the taxes worked out from a Kode Pajak that the User may make follow Faktur Pajak and
// Coretax.

const text = messages.apBills;

/** The header as the form holds it: an unchosen id and an empty date as "". */
export interface BillHeaderValues {
  vendor_id: string;
  vendor_bill_number: string;
  bill_date: string;
  posting_date: string;
  due_date: string;
  notes: string;
  /** The Vendor's Faktur Pajak: both or neither. */
  tax_invoice_number: string;
  tax_invoice_date: string;
  /** Of a Faktur Pajak Pengganti: the date of the one it replaces, where asked. */
  tax_invoice_first_date: string;
  /** The number the saved Draf holds, "" for none; never typed. */
  saved_tax_invoice_number: string;
}

/** The header rules the server also checks, field by field; refineBillHeader has the rest. */
export const billHeaderShape = {
  vendor_id: z.string().min(1, { error: text.vendorRequired }),
  vendor_bill_number: documentText('short', text.billNumberRequired),
  bill_date: requiredDate(text.billDateRequired),
  posting_date: requiredDate(text.postingDateRequired),
  due_date: requiredDate(text.dueDateRequired),
  notes: documentText('long'),
  tax_invoice_number: z.string().trim(),
  tax_invoice_date: optionalDate(),
  tax_invoice_first_date: z.string(),
  saved_tax_invoice_number: z.string(),
};

/** The header rules that read two fields. */
export function refineBillHeader(values: BillHeaderValues, ctx: z.RefinementCtx) {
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
    return;
  }
  if (!taxInvoiceNumberPattern.test(values.tax_invoice_number)) {
    refuseTaxInvoice('number', text.taxInvoiceNumberInvalid);
  }
  if (values.tax_invoice_date === '') {
    refuseTaxInvoice('date', text.taxInvoiceDateRequired);
  }
  if (asksFirstDate(values.tax_invoice_number, values.saved_tax_invoice_number)) {
    const problem = firstDateProblem(values.tax_invoice_first_date, values.tax_invoice_date);
    if (problem !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['tax_invoice_first_date'], message: problem });
    }
  }
}

export const billHeaderFields = [
  'vendor_id',
  'vendor_bill_number',
  'bill_date',
  'posting_date',
  'due_date',
  'tax_invoice_number',
  'tax_invoice_date',
  'tax_invoice_first_date',
  'notes',
] as const;

/** A new bill is dated today, its Jatuh tempo left for the Vendor's Termin to fill. */
export function newBillHeaderValues(today: string): BillHeaderValues {
  return {
    vendor_id: '',
    vendor_bill_number: '',
    bill_date: today,
    posting_date: today,
    due_date: '',
    notes: '',
    tax_invoice_number: '',
    tax_invoice_date: '',
    tax_invoice_first_date: '',
    saved_tax_invoice_number: '',
  };
}

/** What of a saved bill of either kind its header holds. */
type SavedHeader = Pick<
  APBill,
  | 'vendor'
  | 'vendor_bill_number'
  | 'bill_date'
  | 'posting_date'
  | 'due_date'
  | 'notes'
  | 'tax_invoice'
>;

export function billHeaderValues(bill: SavedHeader): BillHeaderValues {
  return {
    vendor_id: bill.vendor.id,
    vendor_bill_number: bill.vendor_bill_number,
    bill_date: bill.bill_date,
    posting_date: bill.posting_date,
    due_date: bill.due_date,
    notes: bill.notes ?? '',
    tax_invoice_number: bill.tax_invoice?.number ?? '',
    tax_invoice_date: bill.tax_invoice?.date ?? '',
    tax_invoice_first_date:
      bill.tax_invoice !== undefined && isPengganti(bill.tax_invoice.number)
        ? bill.tax_invoice.first_date
        : '',
    saved_tax_invoice_number: bill.tax_invoice?.number ?? '',
  };
}

export function billHeaderInput(values: BillHeaderValues) {
  return {
    vendor_id: values.vendor_id,
    vendor_bill_number: values.vendor_bill_number,
    bill_date: values.bill_date,
    posting_date: values.posting_date,
    due_date: values.due_date,
    ...(values.notes === '' ? {} : { notes: values.notes }),
    ...(values.tax_invoice_number === '' ? {} : { tax_invoice_number: values.tax_invoice_number }),
    ...(values.tax_invoice_date === '' ? {} : { tax_invoice_date: values.tax_invoice_date }),
    ...(asksFirstDate(values.tax_invoice_number, values.saved_tax_invoice_number)
      ? { tax_invoice_first_date: values.tax_invoice_first_date }
      : {}),
  };
}

/** What the User made of a tax, as a canonical decimal; null while it follows the computation. */
export function typedTax(value: string | null): string | null {
  return value === null ? null : parseAmount(value);
}

/** What the taxes of one priced value are worked out from and held against. */
export interface TaxedLine {
  quantity: string;
  unit_price: string;
  tax_code_id: string;
  /** PPN and PPh 23 as the User made them; null while they follow the computation. */
  ppn_amount: string | null;
  pph23_amount: string | null;
  /** The value (lineValue) the User's taxes were typed against; they hold while it stays. */
  tax_basis: string;
  ppn_creditable: boolean;
}

export type TaxField = 'ppn_amount' | 'pph23_amount';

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
export function heldTax(line: TaxedLine, field: TaxField): string | null {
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

/** The taxes of a line the User changed, as the request names them. */
export function changedTaxes(line: TaxedLine) {
  const ppn = typedTax(heldTax(line, 'ppn_amount'));
  const pph23 = typedTax(heldTax(line, 'pph23_amount'));
  return {
    ...(ppn === null ? {} : { ppn_amount: ppn }),
    ...(pph23 === null ? {} : { pph23_amount: pph23 }),
  };
}

/**
 * The rules of the taxes the User typed. A tax the line's value has left behind shows as worked
 * out, so it is not checked. `overValue` is said of a PPh 23 above the value it is withheld from.
 */
export function refineTaxes(
  line: TaxedLine,
  currency: Currency,
  overValue: string,
  refuse: (field: TaxField, message: string) => void,
) {
  const decimals = taxDecimals(currency);
  for (const field of ['ppn_amount', 'pph23_amount'] as const) {
    const typed = heldTax(line, field);
    if (typed === null || typed.trim() === '') {
      continue;
    }
    const parsed = parseAmount(typed);
    if (parsed === null) {
      refuse(field, text.taxInvalid);
    } else if (decimalPlaces(parsed) > decimals) {
      refuse(field, decimals === 0 ? text.taxWholeUnit : text.tooManyDecimals(decimals));
    } else if (field === 'pph23_amount') {
      const quantity = parseAmount(line.quantity);
      const price = parseAmount(line.unit_price);
      if (
        quantity !== null &&
        price !== null &&
        compareAmounts(parsed, priceLine(quantity, price, null, currency).amount) > 0
      ) {
        refuse(field, overValue);
      }
    }
  }
}

/** Whether a Vendor and Kode Pajak may not go together: PPN from a Vendor who is not PKP. */
export function refusesPpn({
  vendors,
  tax_codes,
}: Pick<APBillFormOptions, 'vendors' | 'tax_codes'>) {
  const notPkp = new Set(vendors.filter((v) => !v.is_pkp).map((v) => v.id));
  const withPpn = new Set(tax_codes.filter((t) => isPositive(t.ppn_rate)).map((t) => t.id));
  return (vendorId: string, taxCodeId: string) => notPkp.has(vendorId) && withPpn.has(taxCodeId);
}

export function taxRulesOf(taxCodes: readonly InvoiceTaxCode[]) {
  return new Map(taxCodes.map((t) => [t.id, taxRuleOf(t)]));
}

/** The line as the server will price it, before what the User typed for its taxes. */
export function previewTaxes(
  line: TaxedLine,
  rules: ReturnType<typeof taxRulesOf>,
  hasNpwp: boolean,
  currency: Currency,
) {
  const rule = rules.get(line.tax_code_id);
  return previewLine(
    line.quantity,
    line.unit_price,
    rule === undefined ? null : forPayee(rule, hasNpwp),
    currency,
  );
}

/** What a line's Kode Pajak and Vendor make of its taxes, and which of them the User changed. */
export function lineTaxes(
  line: TaxedLine,
  rules: ReturnType<typeof taxRulesOf>,
  vendor: { isPkp: boolean; hasNpwp: boolean },
  currency: Currency,
) {
  const rule = rules.get(line.tax_code_id);
  const computed = rule === undefined ? null : previewTaxes(line, rules, vendor.hasNpwp, currency);
  const bears = {
    ppn: vendor.isPkp && rule !== undefined && isPositive(rule.ppnRate),
    pph23: rule !== undefined && isPositive(rule.pph23Rate),
  };
  const changed = (field: TaxField, worked: string) => {
    const typed = typedTax(heldTax(line, field));
    return typed !== null && compareAmounts(typed, worked) !== 0;
  };
  return {
    computed,
    bears,
    differs: {
      ppn: computed !== null && bears.ppn && changed('ppn_amount', computed.ppn),
      pph23: computed !== null && bears.pph23 && changed('pph23_amount', computed.pph23),
    },
  };
}

/** One priced value's taxes in a form, as the fields of its own paths. */
export interface TaxedForm {
  line: () => TaxedLine;
  clear: (field: TaxField) => void;
  setBasis: (value: string) => void;
  /** Checks a tax again when it has a message on it. */
  recheck: (field: TaxField) => void;
}

/** Puts a tax back to what is worked out, when the User had changed it. */
export function restoreTax(form: TaxedForm, field: TaxField) {
  if (form.line()[field] !== null) {
    form.clear(field);
  }
}

/** Another Kode Pajak or Vendor leaves what the User made of the taxes behind. */
export function restoreTaxes(form: TaxedForm) {
  restoreTax(form, 'ppn_amount');
  restoreTax(form, 'pph23_amount');
}

/**
 * Holds a tax about to be typed against what the line is worth now; the other tax of an earlier
 * value goes with that value.
 */
export function holdTax(form: TaxedForm, field: TaxField) {
  const value = lineValue(form.line());
  if (form.line().tax_basis !== value) {
    restoreTax(form, field === 'ppn_amount' ? 'pph23_amount' : 'ppn_amount');
    form.setBasis(value);
  }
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
  current: Pick<BillHeaderValues, 'bill_date' | 'posting_date' | 'due_date'>,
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

/**
 * The form of either bill, seen as only the header they share, so one component can draw it. Like
 * cashMovementControl, it only reads and writes those fields by path.
 */
export function billHeaderForm<Values extends BillHeaderValues>(
  form: UseFormReturn<Values>,
): UseFormReturn<BillHeaderValues> {
  return form as unknown as UseFormReturn<BillHeaderValues>;
}

export interface TaxValues {
  ppn_amount: string | null;
  pph23_amount: string | null;
  ppn_creditable: boolean;
}

/** A form as only its taxes: of one value, or of each of its lines. */
export interface TaxFormValues extends TaxValues {
  lines: TaxValues[];
}

/**
 * The control of a form that holds taxes, seen as only those fields, so one component can draw
 * them. Like moneyHeaderControl, it only reads and writes those fields by path.
 */
export function taxControl<Values extends FieldValues>(
  control: Control<Values>,
): Control<TaxFormValues> {
  return control as unknown as Control<TaxFormValues>;
}

/** A tax's name in the form, on line `index` or, without one, on the one value. */
export function taxPath<Name extends keyof TaxValues>(index: number | undefined, field: Name) {
  return index === undefined ? field : linePath(index, field);
}
