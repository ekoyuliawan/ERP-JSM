// Compile-time proof that `satisfies z.ZodType<UpdateCompanySettingsRequest>` (as used by
// companySettingsFormSchema) rejects a schema that drifted from the OpenAPI request type.
// If the lock ever stopped working, these @ts-expect-error lines would fail `tsc -b`.
import { z } from 'zod';

import type { UpdateCompanySettingsRequest } from './api/client';
import { type MatchesRequest, companySettingsFormSchema } from './companySettingsForm';

const withoutVersion = z.object({
  legal_name: z.string(),
  npwp: z.string(),
  address: z.string(),
});
// @ts-expect-error a schema without `version` cannot produce a valid request
export const noVersion = withoutVersion satisfies z.ZodType<UpdateCompanySettingsRequest>;

const npwpAsNumber = z.object({
  legal_name: z.string(),
  npwp: z.number(),
  address: z.string(),
  version: z.number(),
});
// @ts-expect-error `npwp` must stay a string in the request
export const numericNpwp = npwpAsNumber satisfies z.ZodType<UpdateCompanySettingsRequest>;

// The other direction: a form field the request does not have, such as Base Currency.
export const withBaseCurrency = companySettingsFormSchema.extend({
  base_currency_code: z.string(),
});
// @ts-expect-error a field outside the request (base_currency_code) must not be sent
export const extraField: MatchesRequest<typeof withBaseCurrency> = true;
