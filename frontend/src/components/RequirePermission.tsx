import type { ReactNode } from 'react';

import { useMe } from '../hooks/useAuth';
import type { Permission } from '../lib/api/client';
import { can } from '../lib/permissions';
import { Forbidden } from './Forbidden';

interface RequirePermissionProps {
  permission: Permission;
  children: ReactNode;
}

// The server enforces every Permission; this only spares the User a page they cannot use.
export function RequirePermission({ permission, children }: RequirePermissionProps) {
  const me = useMe();
  if (me.data === undefined) {
    return null;
  }
  return can(me.data, permission) ? children : <Forbidden />;
}
