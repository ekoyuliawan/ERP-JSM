import { z } from 'zod';

import type { CompanySettings, UpdateCompanySettingsRequest } from './api/client';
import { messages } from './messages';

const text = messages.companySettings;

const shortText = z.string().trim().max(100, { error: text.shortTextTooLong });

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
  // Printed on every Sales Invoice; the column holds at most 1.000 characters.
  payment_instructions: z.string().trim().max(1000, { error: text.paymentInstructionsTooLong }),
  // Printed on documents; each may stay empty.
  phone: shortText,
  email: shortText.refine((value) => value === '' || z.email().safeParse(value).success, {
    error: text.emailInvalid,
  }),
  signatory_name: shortText,
  signatory_title: shortText,
  signing_city: shortText,
  fiscal_year_start_month: z.number().int().min(1).max(12),
  version: z.number().int(),
}) satisfies z.ZodType<UpdateCompanySettingsRequest>;

export type CompanySettingsFormValues = z.infer<typeof companySettingsFormSchema>;

type Exactly<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/** `true` only when a schema produces exactly the request's fields, no fewer and no more. */
export type MatchesRequest<Schema extends z.ZodType> = Exactly<
  z.output<Schema>,
  Required<UpdateCompanySettingsRequest>
>;

// `satisfies` above catches missing or retyped fields; this catches extra ones, such as a
// base_currency_code that must never be sent.
export const formSchemaMatchesRequest: MatchesRequest<typeof companySettingsFormSchema> = true;

export const editableFields = [
  'legal_name',
  'npwp',
  'nitku',
  'address',
  'payment_instructions',
  'phone',
  'email',
  'signatory_name',
  'signatory_title',
  'signing_city',
  'fiscal_year_start_month',
] as const;

export function toFormValues(settings: CompanySettings): CompanySettingsFormValues {
  return {
    legal_name: settings.legal_name,
    npwp: settings.npwp,
    nitku: settings.nitku ?? '',
    address: settings.address,
    payment_instructions: settings.payment_instructions ?? '',
    phone: settings.phone ?? '',
    email: settings.email ?? '',
    signatory_name: settings.signatory_name ?? '',
    signatory_title: settings.signatory_title ?? '',
    signing_city: settings.signing_city ?? '',
    fiscal_year_start_month: settings.fiscal_year_start_month,
    version: settings.version,
  };
}
