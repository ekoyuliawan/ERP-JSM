// Compile-time proof that the admin fixture holds every Permission of the OpenAPI contract: a
// Permission added to the contract and not to everyPermission fails `tsc -b` in auth.ts. If the
// lock ever stopped working, the @ts-expect-error line below would fail instead.
import type { Permission } from '../lib/api/client';
import type { EveryPermissionListed } from './auth';

// The same lock as seen from the contract: a Permission the fixture does not list.
// @ts-expect-error a new Permission left out of everyPermission is not `true` but its own name
export const unlisted: EveryPermissionListed<Permission | 'customer_payment.post'> = true;
