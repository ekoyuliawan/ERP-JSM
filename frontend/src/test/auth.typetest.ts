// Proof that the lock in auth.ts holds: were it ever to stop, the @ts-expect-error below would
// fail `tsc -b`.
import type { Permission } from '../lib/api/client';
import type { EveryPermissionListed } from './auth';

// @ts-expect-error a new Permission left out of everyPermission is not `true` but its own name
export const unlisted: EveryPermissionListed<Permission | 'purchase_invoice.post'> = true;
