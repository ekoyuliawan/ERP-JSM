import { useContext, useEffect, useSyncExternalStore } from 'react';

import { SessionExpiryContext } from '../lib/sessionExpiry';

/**
 * The state of the Session's expiry. A screen that says it `canAsk` is the one asked to have the
 * User sign in again, instead of being left for /login.
 */
export function useSessionExpiry(canAsk = false) {
  const expiry = useContext(SessionExpiryContext);
  useEffect(() => (canAsk ? expiry.host() : undefined), [expiry, canAsk]);
  const state = useSyncExternalStore(expiry.subscribe, expiry.state);
  return { ...state, renew: expiry.renew };
}
