import { z } from 'zod';

import type { CreateRoleRequest, Permission, RoleDetail } from './api/client';
import { documentText } from './documentForm';
import { messages } from './messages';
import { rowsMissingRead } from './permissionTable';

const text = messages.roles;

/** The search of the page of a new Role: the Role it copies, when it starts from another. */
export const newRoleSearchSchema = z.object({ from: z.string().optional().catch(undefined) });

export const roleSchema = z.object({
  name: documentText('short', text.nameRequired),
  // The table ticks each Lihat with the box that needs it, so only a Role written without the
  // screen lacks one. It is said here in the table's names, before the server says it in codes.
  permissions: z
    .array(z.custom<Permission>((value) => typeof value === 'string'))
    .superRefine((held, context) => {
      const rows = rowsMissingRead(held);
      if (rows.length > 0) {
        context.addIssue({ code: 'custom', message: text.missingRead(rows.join(', ')) });
      }
    }),
}) satisfies z.ZodType<CreateRoleRequest>;

export type RoleValues = z.infer<typeof roleSchema>;

export const roleFields = ['name', 'permissions'] as const;

/** A Role's own values; a new one starts with `copied`, the Permissions of the Role it copies. */
export function roleDefaults(
  role: RoleDetail | undefined,
  copied: readonly Permission[] = [],
): RoleValues {
  return role === undefined
    ? { name: '', permissions: [...copied].sort() }
    : { name: role.name, permissions: [...role.permissions].sort() };
}

/** How many Permissions were ticked or cleared. */
export function changedPermissions(
  before: readonly Permission[],
  after: readonly Permission[],
): number {
  const was = new Set(before);
  const now = new Set(after);
  const cleared = before.filter((permission) => !now.has(permission));
  return cleared.length + after.filter((permission) => !was.has(permission)).length;
}

/** The name a Role goes by on screen: ADMINISTRATOR has a Label UI of its own. */
export function roleName(role: { name: string; is_system: boolean }): string {
  return role.is_system ? text.administratorName : role.name;
}

/** The Roles of a User in one line: the first, and how many more; nothing for one without any. */
export function rolesSummary(roles: readonly Parameters<typeof roleName>[0][]): string | undefined {
  const [first, ...others] = roles;
  return first === undefined ? undefined : messages.nav.rolesHeld(roleName(first), others.length);
}
