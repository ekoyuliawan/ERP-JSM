import { z } from 'zod';

import type { ChangePasswordRequest } from './api/client';
import { messages } from './messages';

const text = messages.password;

// What a password may be is the server's to judge: here only what it never sees, the repeat.
export const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, { error: text.currentRequired }),
    new_password: z.string().min(1, { error: text.newRequired }),
    repeat_password: z.string().min(1, { error: text.repeatRequired }),
  })
  .refine((values) => ['', values.new_password].includes(values.repeat_password), {
    path: ['repeat_password'],
    error: text.mismatch,
  });

export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

/** In the order on screen. */
export const changePasswordFields = [
  'current_password',
  'new_password',
  'repeat_password',
] as const;

export function changePasswordRequest({
  current_password,
  new_password,
}: ChangePasswordValues): ChangePasswordRequest {
  return { current_password, new_password };
}
