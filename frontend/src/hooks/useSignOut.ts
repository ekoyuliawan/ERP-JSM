import { useNavigate } from '@tanstack/react-router';

import { forgetRecentlyOpened } from '../lib/recentlyOpened';
import { useLogout, useMe } from './useAuth';

/**
 * Keluar: ends the Session and goes to /login. No question about unsaved input: the Session it
 * would be saved with has ended. Called by what stays on screen while it does.
 */
export function useSignOut() {
  const logout = useLogout();
  const navigate = useNavigate();
  const userId = useMe().data?.id;
  return () => {
    logout.mutate(undefined, {
      onSuccess: () => {
        if (userId !== undefined) {
          forgetRecentlyOpened(userId);
        }
        void navigate({ to: '/login', ignoreBlocker: true });
      },
    });
  };
}
