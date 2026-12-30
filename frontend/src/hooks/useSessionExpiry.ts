import { useContext, useEffect, useSyncExternalStore } from 'react';

import { SessionExpiryContext } from '../lib/sessionExpiry';

/**
 * The state of the Session's expiry. A screen that says whether it `canAsk` is the one asked to
 * have the User sign in again, instead of being left for /login; while it is asking it stays so.
 */
export function useSessionExpiry(canAsk?: boolean) {
  const expiry = useContext(SessionExpiryContext);
  const state = useSyncExternalStore(expiry.subscribe, expiry.state);
  const hosting = canAsk !== undefined && (canAsk || state.expired);
  useEffect(() => (hosting ? expiry.host() : undefined), [expiry, hosting]);
  return { ...state, renew: expiry.renew };
}
