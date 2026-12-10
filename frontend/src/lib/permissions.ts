import type { Me, Permission } from './api/client';

export function can(me: Me, permission: Permission): boolean {
  return me.permissions.includes(permission);
}
