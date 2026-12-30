import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { forgetRecentlyOpened } from '../lib/recentlyOpened';
import { useLogout, useMe } from './useAuth';

/**
 * Keluar: ends the Session and goes to /login. No question about unsaved input: the Session it
 * would be saved with has ended. Called by what stays on screen while it does. With the Session
 * already ended it goes there even when the server cannot be told.
 */
export function useSignOut({ sessionEnded = false } = {}) {
  const logout = useLogout();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const userId = useMe().data?.id;
  return () => {
    // Before the server answers: a Session that has ended already refuses, and the names must go.
    if (userId !== undefined) {
      forgetRecentlyOpened(userId);
    }
    const leave = () => {
      // Clear only once the shell has gone: its still-mounted queries would otherwise
      // refetch straight back into the emptied cache, and be refused.
      void navigate({ to: '/login', ignoreBlocker: true }).then(() => {
        queryClient.clear();
      });
    };
    logout.mutate(undefined, { onSuccess: leave, ...(sessionEnded && { onError: leave }) });
  };
}
