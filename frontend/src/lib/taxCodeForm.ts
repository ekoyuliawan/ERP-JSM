import { z } from 'zod';

import type { CreateTaxCodeRequest } from './api/client';
import { messages } from './messages';
import { rateOfPercent } from './taxRate';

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
    name: z.string().trim().min(1, { error: text.nameRequired }),
    dpp_numerator: wholeNumber,
    dpp_denominator: wholeNumber,
    ppn_rate: percent,
    pph23_rate: percent,
  })
  .refine(
    // DPP Nilai Lain is a part of the line amount, never more than all of it.
    ({ dpp_numerator, dpp_denominator }) => Number(dpp_denominator) >= Number(dpp_numerator),
    { error: text.denominatorBelowNumerator, path: ['dpp_denominator'] },
  );

export type NewTaxCodeValues = z.infer<typeof newTaxCodeSchema>;

export const newTaxCodeDefaults: NewTaxCodeValues = {
  code: '',
  name: '',
  dpp_numerator: '1',
  dpp_denominator: '1',
  ppn_rate: '',
  pph23_rate: '',
};

/** The request for values that passed newTaxCodeSchema: percents become fractions. */
export function createTaxCodeRequest(values: NewTaxCodeValues): CreateTaxCodeRequest {
  return {
    code: values.code,
    name: values.name,
    dpp_numerator: Number(values.dpp_numerator),
    dpp_denominator: Number(values.dpp_denominator),
    ppn_rate: rateOfPercent(values.ppn_rate) ?? values.ppn_rate,
    pph23_rate: rateOfPercent(values.pph23_rate) ?? values.pph23_rate,
  };
}

// The code, ratio and rates never change once created, so an edit only carries the name
// and status.
export const taxCodeChangeSchema = z.object({
  name: z.string().trim().min(1, { error: text.nameRequired }),
  is_active: z.boolean(),
});

export type TaxCodeChangeValues = z.infer<typeof taxCodeChangeSchema>;
