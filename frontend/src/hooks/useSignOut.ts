import { useNavigate } from '@tanstack/react-router';

import { useLogout } from './useAuth';

/**
 * Keluar: ends the Session and goes to /login. No question about unsaved input: the Session it
 * would be saved with has ended. Called by what stays on screen while it does.
 */
export function useSignOut() {
  const logout = useLogout();
  const navigate = useNavigate();
  return () => {
    logout.mutate(undefined, {
      onSuccess: () => {
        void navigate({ to: '/login', ignoreBlocker: true });
      },
    });
  };
}
