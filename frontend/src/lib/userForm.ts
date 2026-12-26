import { z } from 'zod';

import type { CreateUserRequest } from './api/client';
import { documentText } from './documentForm';
import { messages } from './messages';

const text = messages.users;

// What an email has to be, and whether it is free, are the server's to judge.
export const userSchema = z.object({
  name: documentText('short', text.nameRequired),
  email: z.string().trim().min(1, { error: text.emailRequired }),
  role_ids: z.array(z.string()).min(1, { error: text.rolesRequired }),
  is_active: z.boolean(),
});

export type UserValues = z.infer<typeof userSchema>;

/** In the order on screen. */
export const userFields = ['name', 'email', 'role_ids'] as const;

export function userDefaults(): UserValues {
  return { name: '', email: '', role_ids: [], is_active: true };
}

export function createUserRequest({ name, email, role_ids }: UserValues): CreateUserRequest {
  return { name, email, role_ids };
}
