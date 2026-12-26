import { z } from 'zod';

import type { CreateRoleRequest, Permission, RoleDetail } from './api/client';
import { documentText } from './documentForm';
import { messages } from './messages';

const text = messages.roles;

export const roleSchema = z.object({
  name: documentText('short', text.nameRequired),
  permissions: z.array(z.custom<Permission>((value) => typeof value === 'string')),
}) satisfies z.ZodType<CreateRoleRequest>;

export type RoleValues = z.infer<typeof roleSchema>;

export const roleFields = ['name', 'permissions'] as const;

export function roleDefaults(role: RoleDetail | undefined): RoleValues {
  return role === undefined
    ? { name: '', permissions: [] }
    : { name: role.name, permissions: [...role.permissions].sort() };
}

/** The name a Role goes by on screen: ADMINISTRATOR has a Label UI of its own. */
export function roleName(role: { name: string; is_system: boolean }): string {
  return role.is_system ? text.administratorName : role.name;
}
