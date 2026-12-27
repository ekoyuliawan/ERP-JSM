import { z } from 'zod';

/** What a party's form says when its NPWP or NITKU breaks a rule, in its own words. */
export interface TaxIdentityText {
  npwpInvalid: string;
  nitkuInvalid: string;
  nitkuWithoutNpwp: string;
  nitkuOtherNpwp: string;
}

/** The NPWP and NITKU of a party, both optional; '' means none. */
export function taxIdentityShape(text: TaxIdentityText) {
  return {
    npwp: z
      .string()
      .trim()
      .regex(/^(\d{16})?$/, { error: text.npwpInvalid }),
    nitku: z
      .string()
      .trim()
      .regex(/^(\d{22})?$/, { error: text.nitkuInvalid }),
  };
}

/** A NITKU is the NPWP followed by six digits for the place of business. */
export function withNitkuRules<Schema extends z.ZodType<{ npwp: string; nitku: string }>>(
  schema: Schema,
  text: TaxIdentityText,
): Schema {
  return schema
    .refine(({ npwp, nitku }) => nitku === '' || npwp !== '', {
      error: text.nitkuWithoutNpwp,
      path: ['nitku'],
    })
    .refine(({ npwp, nitku }) => nitku === '' || npwp === '' || nitku.startsWith(npwp), {
      error: text.nitkuOtherNpwp,
      path: ['nitku'],
    });
}
