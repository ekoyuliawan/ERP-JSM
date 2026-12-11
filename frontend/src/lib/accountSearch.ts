import { z } from 'zod';

// A hand-edited or stale URL falls back to the whole Chart of Accounts.
export const accountSearchSchema = z.object({
  unmapped: z.boolean().default(false).catch(false),
});

export type AccountSearch = z.infer<typeof accountSearchSchema>;

/** Left out of the URL, so a plain link and the whole chart look the same. */
export const accountSearchDefaults: AccountSearch = { unmapped: false };
