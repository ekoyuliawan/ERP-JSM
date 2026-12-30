import { z } from 'zod';

import type { APBill, APBillFormOptions, APBillInput, Currency } from './api/client';
import {
  type BillHeaderValues,
  type TaxedLine,
  billHeaderFields,
  billHeaderInput,
  billHeaderShape,
  billHeaderValues,
  changedTaxes,
  lineValue,
  newBillHeaderValues,
  refineBillHeader,
  refineTaxes,
  refusesPpn,
} from './billForm';
import {
  documentFields,
  documentLines,
  documentText,
  isBlankLine,
  isIncompleteLine,
  type PricedLineValues,
  pricedLineRules,
  positiveAmount,
} from './documentForm';
import { messages } from './messages';
import { formatAmount, formatQuantity, parseAmount, sumAmounts } from './money';

const text = messages.apBills;

/** A line as the form holds it: numbers as typed (id-ID), an unchosen id as "". */
export interface APBillLineValues extends PricedLineValues, TaxedLine {
  account_id: string;
}

/** A Baris pengurang as the form holds it. */
export interface APBillDeductionValues {
  account_id: string;
  description: string;
  cost_center_id: string;
  amount: string;
}

/** A Uang Muka Vendor the bill deducts, as the form holds it. */
export interface APBillDepositValues {
  vendor_deposit_id: string;
  amount: string;
}

export interface APBillValues extends BillHeaderValues {
  lines: APBillLineValues[];
  deductions: APBillDeductionValues[];
  deposits: APBillDepositValues[];
}

/** What a line needs to be complete, and so to be counted and submitted. */
const requiredLineFields = ['account_id', 'description', 'quantity', 'unit_price'] as const;
const requiredDeductionFields = ['account_id', 'description', 'amount'] as const;

/** Whether `line` is one the bill counts: filled in with all it needs. */
export function isCompleteBillLine(line: APBillLineValues): boolean {
  return requiredLineFields.every((field) => line[field].trim() !== '');
}

export function isIncompleteBillLine({ ...line }: APBillLineValues): boolean {
  return !isBlankLine(line) && !isCompleteBillLine(line);
}

export function isIncompleteDeduction(deduction: APBillDeductionValues): boolean {
  return isIncompleteLine({ ...deduction }, requiredDeductionFields);
}

/** Σ Nominal of the deductions the bill counts: the complete ones. */
export function totalDeductions(deductions: readonly APBillDeductionValues[]) {
  return sumAmounts(
    deductions.map((deduction) =>
      requiredDeductionFields.every((field) => deduction[field].trim() !== '')
        ? (parseAmount(deduction.amount) ?? '0')
        : '0',
    ),
  );
}

/**
 * The draft rules the server also checks, so most mistakes show before saving. `options` says who
 * is not PKP and which Kode Pajak bears PPN; `currency` what a tax and a Nominal may hold.
 */
export function apBillSchema(
  options: Pick<APBillFormOptions, 'vendors' | 'tax_codes'>,
  currency: Currency,
) {
  const noPpn = refusesPpn(options);
  return z
    .object({
      ...billHeaderShape,
      lines: documentLines(
        z.object({
          account_id: z.string(),
          ...pricedLineRules(text, { partial: true }),
          ppn_amount: z.string().nullable(),
          pph23_amount: z.string().nullable(),
          tax_basis: z.string(),
          ppn_creditable: z.boolean(),
        }),
      ),
      deductions: documentLines(
        z.object({
          account_id: z.string(),
          description: documentText('long'),
          cost_center_id: z.string(),
          amount: positiveAmount(currency, text, { partial: true }),
        }),
      ),
      deposits: z.array(
        z.object({ vendor_deposit_id: z.string(), amount: positiveAmount(currency, text) }),
      ),
    })
    .superRefine((values, ctx) => {
      refineBillHeader(values, ctx);
      values.lines.forEach((line, index) => {
        refineTaxes(line, currency, text.pph23OverLine, (field, message) => {
          ctx.addIssue({ code: 'custom', path: ['lines', index, field], message });
        });
        if (noPpn(values.vendor_id, line.tax_code_id)) {
          ctx.addIssue({
            code: 'custom',
            path: ['lines', index, 'tax_code_id'],
            message: text.notPkpTax,
          });
        }
      });
    }) satisfies z.ZodType<APBillValues>;
}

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
 * Every field the form shows a server error on, for a form with `lineCount` lines,
 * `deductionCount` deductions and `depositCount` deposits.
 */
export function apBillFields(lineCount: number, deductionCount: number, depositCount: number) {
  const deductions = Array.from({ length: deductionCount }, (_, i) =>
    deductionFields.map((field) => deductionPath(i, field)),
  ).flat();
  const deposits = Array.from({ length: depositCount }, (_, i) => depositAmountPath(i));
  return [...documentFields(billHeaderFields, lineFields, lineCount), ...deductions, ...deposits];
}

export function depositAmountPath(index: number): `deposits.${number}.amount` {
  // String(index) of an integer index is what the template type stands for.
  return `deposits.${String(index)}.amount` as `deposits.${number}.amount`;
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

export function newAPBillValues(today: string): APBillValues {
  return { ...newBillHeaderValues(today), lines: [emptyLine()], deductions: [], deposits: [] };
}

export function apBillValues(bill: APBill): APBillValues {
  const { minor_unit: minorUnit } = bill.currency;
  // What a Draf saved incomplete lacks is left empty.
  const typed = (amount: string | undefined) =>
    amount === undefined ? '' : formatAmount(amount, minorUnit);
  return {
    ...billHeaderValues(bill),
    lines: bill.lines.map((line) => {
      const quantity = line.quantity === undefined ? '' : formatQuantity(line.quantity);
      const unitPrice = typed(line.unit_price);
      return {
        account_id: line.account?.id ?? '',
        description: line.description,
        quantity,
        unit_price: unitPrice,
        tax_code_id: line.tax_code?.id ?? '',
        cost_center_id: line.cost_center?.id ?? '',
        ppn_amount: line.ppn_overridden ? typed(line.ppn_amount) : null,
        pph23_amount: line.pph23_overridden ? typed(line.pph23_amount) : null,
        tax_basis: lineValue({ quantity, unit_price: unitPrice }),
        ppn_creditable: line.ppn_creditable,
      };
    }),
    deductions: bill.deductions.map((deduction) => ({
      account_id: deduction.account?.id ?? '',
      description: deduction.description,
      cost_center_id: deduction.cost_center?.id ?? '',
      amount: typed(deduction.amount),
    })),
    deposits: bill.deposits.map((deposit) => ({
      vendor_deposit_id: deposit.vendor_deposit_id,
      amount: formatAmount(deposit.amount, minorUnit),
    })),
  };
}

/** The request for values that passed the schema: numbers become exact decimal strings. */
export function apBillInput(values: APBillValues): APBillInput {
  const deductions = values.deductions.filter((deduction) => !isBlankLine(deduction));
  // An isian left empty is left out; the Draf is saved without it.
  const exact = (typed: string) => parseAmount(typed) ?? typed;
  return {
    ...billHeaderInput(values),
    lines: values.lines
      .filter((line) => !isBlankLine(line))
      .map((line) => ({
        ...(line.account_id === '' ? {} : { account_id: line.account_id }),
        ...(line.description === '' ? {} : { description: line.description }),
        ...(line.quantity.trim() === '' ? {} : { quantity: exact(line.quantity) }),
        ...(line.unit_price.trim() === '' ? {} : { unit_price: exact(line.unit_price) }),
        ...(line.tax_code_id === '' ? {} : { tax_code_id: line.tax_code_id }),
        ...(line.cost_center_id === '' ? {} : { cost_center_id: line.cost_center_id }),
        ...changedTaxes(line),
        ...(line.ppn_creditable ? {} : { ppn_creditable: false }),
      })),
    ...(deductions.length === 0
      ? {}
      : {
          deductions: deductions.map((deduction) => ({
            ...(deduction.account_id === '' ? {} : { account_id: deduction.account_id }),
            ...(deduction.description === '' ? {} : { description: deduction.description }),
            ...(deduction.amount.trim() === '' ? {} : { amount: exact(deduction.amount) }),
            ...(deduction.cost_center_id === ''
              ? {}
              : { cost_center_id: deduction.cost_center_id }),
          })),
        }),
    ...(values.deposits.length === 0
      ? {}
      : {
          deposits: values.deposits.map((deposit) => ({
            vendor_deposit_id: deposit.vendor_deposit_id,
            amount: parseAmount(deposit.amount) ?? deposit.amount,
          })),
        }),
  };
}
