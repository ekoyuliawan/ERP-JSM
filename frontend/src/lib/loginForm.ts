import { z } from 'zod';

import type { LoginRequest } from './api/client';
import { messages } from './messages';

// `satisfies` locks the form schema to the OpenAPI request type: a contract change that
// renames or retypes a field breaks the build instead of the login.
export const loginFormSchema = z.object({
  email: z.email({
    error: ({ input }) => (input === '' ? messages.auth.emailRequired : messages.auth.emailInvalid),
  }),
  password: z.string().min(1, { error: messages.auth.passwordRequired }),
}) satisfies z.ZodType<LoginRequest>;
