// Proof that the lock in permissionTable.ts holds: were it ever to stop, the @ts-expect-error
// below would fail `tsc -b`.
import type { Permission } from './api/client';
import type { EveryPermissionPlaced } from './permissionTable';

// @ts-expect-error a new Permission with no row in the table is not `true` but its own name
export const unplaced: EveryPermissionPlaced<Permission | 'purchase_invoice.post'> = true;
