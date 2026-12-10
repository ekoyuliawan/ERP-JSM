// Compile-time proof that `satisfies z.ZodType<UpdateCompanySettingsRequest>` (as used by
// companySettingsFormSchema) rejects a schema that drifted from the OpenAPI request type.
// If the lock ever stopped working, these @ts-expect-error lines would fail `tsc -b`.
import { z } from 'zod';

import type { UpdateCompanySettingsRequest } from './api/client';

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
