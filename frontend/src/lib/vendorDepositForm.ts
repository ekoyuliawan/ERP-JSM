import { z } from 'zod';

import type {
  Currency,
  VendorDeposit,
  VendorDepositFormOptions,
  VendorDepositInput,
} from './api/client';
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
import { documentText, positiveAmount } from './documentForm';
import { messages } from './messages';
import { formatAmount, parseAmount } from './money';

const text = messages.vendorDeposits;

/** A Uang Muka Vendor as the form holds it: the Vendor's bill and one value (ADR 0021). */
export interface VendorDepositValues extends BillHeaderValues {
  description: string;
  amount: string;
  tax_code_id: string;
  /** PPN and PPh 23 as the User made them; null while they follow the computation. */
  ppn_amount: string | null;
  pph23_amount: string | null;
  /** The value (lineValue) the User's taxes were typed against; they hold while it stays. */
  tax_basis: string;
  ppn_creditable: boolean;
}

/** The one value as the tax rules of a priced line read it: 1 × Nominal. */
export function depositLine(
  values: Pick<
    VendorDepositValues,
    'amount' | 'tax_code_id' | 'ppn_amount' | 'pph23_amount' | 'tax_basis' | 'ppn_creditable'
  >,
): TaxedLine {
  const { amount, tax_code_id, ppn_amount, pph23_amount, tax_basis, ppn_creditable } = values;
  return {
    quantity: '1',
    unit_price: amount,
    tax_code_id,
    ppn_amount,
    pph23_amount,
    tax_basis,
    ppn_creditable,
  };
}

/** The draft rules the server also checks, so most mistakes show before saving. */
export function vendorDepositSchema(
  options: Pick<VendorDepositFormOptions, 'vendors' | 'tax_codes'>,
  currency: Currency,
) {
  const noPpn = refusesPpn(options);
  return z
    .object({
      ...billHeaderShape,
      // A Draf may be saved without them; Ajukan asks for both.
      description: documentText('long'),
      amount: positiveAmount(currency, text, { partial: true }),
      tax_code_id: z.string(),
      ppn_amount: z.string().nullable(),
      pph23_amount: z.string().nullable(),
      tax_basis: z.string(),
      ppn_creditable: z.boolean(),
    })
    .superRefine((values, ctx) => {
      refineBillHeader(values, ctx);
      refineTaxes(depositLine(values), currency, text.pph23OverLine, (field, message) => {
        ctx.addIssue({ code: 'custom', path: [field], message });
      });
      if (noPpn(values.vendor_id, values.tax_code_id)) {
        ctx.addIssue({ code: 'custom', path: ['tax_code_id'], message: text.notPkpTax });
      }
    }) satisfies z.ZodType<VendorDepositValues>;
}

/** Every field the form shows a server error on. */
export const vendorDepositFields = [
  ...billHeaderFields.filter((name) => name !== 'notes'),
  'description',
  'amount',
  'tax_code_id',
  'notes',
  'ppn_amount',
  'pph23_amount',
] as const;

export function newVendorDepositValues(today: string): VendorDepositValues {
  return {
    ...newBillHeaderValues(today),
    description: '',
    amount: '',
    tax_code_id: '',
    ppn_amount: null,
    pph23_amount: null,
    tax_basis: '',
    ppn_creditable: true,
  };
}

export function vendorDepositValues(deposit: VendorDeposit): VendorDepositValues {
  const minorUnit = deposit.currency.minor_unit;
  // What a Draf saved incomplete lacks is left empty.
  const typed = (value: string | undefined) =>
    value === undefined ? '' : formatAmount(value, minorUnit);
  const amount = typed(deposit.amount);
  return {
    ...billHeaderValues(deposit),
    description: deposit.description,
    amount,
    tax_code_id: deposit.tax_code?.id ?? '',
    ppn_amount: deposit.ppn_overridden ? typed(deposit.ppn_amount) : null,
    pph23_amount: deposit.pph23_overridden ? typed(deposit.pph23_amount) : null,
    tax_basis: lineValue({ quantity: '1', unit_price: amount }),
    ppn_creditable: deposit.ppn_creditable,
  };
}

/** The request for values that passed the schema: numbers become exact decimal strings. */
export function vendorDepositInput(values: VendorDepositValues): VendorDepositInput {
  return {
    ...billHeaderInput(values),
    description: values.description,
    ...(values.amount.trim() === '' ? {} : { amount: parseAmount(values.amount) ?? values.amount }),
    ...(values.tax_code_id === '' ? {} : { tax_code_id: values.tax_code_id }),
    ...changedTaxes(depositLine(values)),
    ...(values.ppn_creditable ? {} : { ppn_creditable: false }),
  };
}
