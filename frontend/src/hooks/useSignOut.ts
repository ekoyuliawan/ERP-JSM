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
    // Before the server answers: a Session that has ended already refuses, and the names must go.
    if (userId !== undefined) {
      forgetRecentlyOpened(userId);
    }
    logout.mutate(undefined, {
      onSuccess: () => {
        void navigate({ to: '/login', ignoreBlocker: true });
      },
    });
  };
}
