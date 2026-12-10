import { z } from 'zod';

import type { CompanySettings, UpdateCompanySettingsRequest } from './api/client';
import { messages } from './messages';

const text = messages.companySettings;

// `satisfies` locks the form schema to the OpenAPI request type (see the .typetest.ts
// next to this file): a contract change breaks the build instead of the save.
export const companySettingsFormSchema = z.object({
  legal_name: z.string().trim().min(1, { error: text.legalNameRequired }),
  npwp: z
    .string()
    .trim()
    .regex(/^[0-9]{16}$/, { error: text.npwpInvalid }),
  nitku: z
    .string()
    .trim()
    .regex(/^([0-9]{22})?$/, { error: text.nitkuInvalid }),
  address: z.string().trim(),
  version: z.number().int(),
}) satisfies z.ZodType<UpdateCompanySettingsRequest>;

export type CompanySettingsFormValues = z.infer<typeof companySettingsFormSchema>;

export const editableFields = ['legal_name', 'npwp', 'nitku', 'address'] as const;

export function toFormValues(settings: CompanySettings): CompanySettingsFormValues {
  return {
    legal_name: settings.legal_name,
    npwp: settings.npwp,
    nitku: settings.nitku ?? '',
    address: settings.address,
    version: settings.version,
  };
}
