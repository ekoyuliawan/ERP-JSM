import type { ReactNode } from 'react';

import { useMe } from '../hooks/useAuth';
import type { Permission } from '../lib/api/client';
import { canAny } from '../lib/permissions';
import { Forbidden } from './Forbidden';

interface RequirePermissionProps {
  /** One Permission, or the several of which any one is enough. */
  permission: Permission | readonly Permission[];
  children: ReactNode;
}

// The server enforces every Permission; this only spares the User a page they cannot use.
export function RequirePermission({ permission, children }: RequirePermissionProps) {
  const me = useMe();
  if (me.data === undefined) {
    return null;
  }
  const required = typeof permission === 'string' ? [permission] : permission;
  return canAny(me.data, required) ? children : <Forbidden />;
}
