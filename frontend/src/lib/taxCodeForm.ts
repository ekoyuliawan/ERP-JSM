import { z } from 'zod';

import type { CreateTaxCodeRequest, TaxCode, UpdateTaxCodeRequest } from './api/client';
import { documentText } from './documentForm';
import { messages } from './messages';
import { percentOfRate, rateOfPercent } from './taxRate';

const text = messages.taxCodes;

const wholeNumber = z
  .string()
  .trim()
  .regex(/^[1-9]\d{0,8}$/, { error: text.wholeNumber });

const percent = z
  .string()
  .refine((typed) => rateOfPercent(typed) !== null, { error: text.percentInvalid });

// Field names follow the API, so a server error on ppn_rate lands on the percent the User typed.
export const newTaxCodeSchema = z
  .object({
    code: z.string().trim().min(1, { error: text.codeRequired }),
    name: documentText('short', text.nameRequired),
    dpp_numerator: wholeNumber,
    dpp_denominator: wholeNumber,
    ppn_rate: percent,
    pph23_rate: percent,
    is_active: z.boolean(),
  })
  .refine(
    // DPP Nilai Lain is a part of the line amount, never more than all of it.
    ({ dpp_numerator, dpp_denominator }) => Number(dpp_denominator) >= Number(dpp_numerator),
    { error: text.denominatorBelowNumerator, path: ['dpp_denominator'] },
  );

export type TaxCodeValues = z.infer<typeof newTaxCodeSchema>;

// The code, ratio and rates never change once created: a change shows them as they are and
// only checks and sends the name and status.
export const taxCodeChangeSchema = z.object({
  code: z.string(),
  name: documentText('short', text.nameRequired),
  dpp_numerator: z.string(),
  dpp_denominator: z.string(),
  ppn_rate: z.string(),
  pph23_rate: z.string(),
  is_active: z.boolean(),
});

export const taxCodeFields = [
  'code',
  'name',
  'dpp_numerator',
  'dpp_denominator',
  'ppn_rate',
  'pph23_rate',
  'is_active',
] as const;

export function taxCodeDefaults(taxCode: TaxCode | undefined): TaxCodeValues {
  return taxCode === undefined
    ? {
        code: '',
        name: '',
        dpp_numerator: '1',
        dpp_denominator: '1',
        ppn_rate: '',
        pph23_rate: '',
        is_active: true,
      }
    : {
        code: taxCode.code,
        name: taxCode.name,
        dpp_numerator: String(taxCode.dpp_numerator),
        dpp_denominator: String(taxCode.dpp_denominator),
        ppn_rate: percentOfRate(taxCode.ppn_rate),
        pph23_rate: percentOfRate(taxCode.pph23_rate),
        is_active: taxCode.is_active,
      };
}

/** The request for values that passed newTaxCodeSchema: percents become fractions. */
export function createTaxCodeRequest(values: TaxCodeValues): CreateTaxCodeRequest {
  return {
    code: values.code,
    name: values.name,
    dpp_numerator: Number(values.dpp_numerator),
    dpp_denominator: Number(values.dpp_denominator),
    ppn_rate: rateOfPercent(values.ppn_rate) ?? values.ppn_rate,
    pph23_rate: rateOfPercent(values.pph23_rate) ?? values.pph23_rate,
  };
}

export function updateTaxCodeRequest({
  name,
  is_active,
}: TaxCodeValues): Omit<UpdateTaxCodeRequest, 'version'> {
  return { name, is_active };
}

/** The DPP ratio as written in the list, e.g. 11/12. */
export function dppOf({ dpp_numerator, dpp_denominator }: TaxCode): string {
  return `${String(dpp_numerator)}/${String(dpp_denominator)}`;
}
