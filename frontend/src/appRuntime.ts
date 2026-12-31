import type { QueryClient } from '@tanstack/react-query';

import { noteNavigationFocus } from './hooks/useFocusFirstEmpty';
import { noteArrival } from './hooks/useReturnToRow';
import { createAppQueryClient } from './lib/queryClient';
import { type SessionExpiry, createSessionExpiry } from './lib/sessionExpiry';
import { type AppRouter, createAppRouter } from './router';

interface AppRuntimeOptions {
  retry?: number | false;
  // Tests raise it to prove that a change reloads what it affects (test/renderApp).
  staleTime?: number | undefined;
}

/** The query cache and router of one running app; they share the lost-Session handling. */
export interface AppRuntime {
  queryClient: QueryClient;
  router: AppRouter;
  sessionExpiry: SessionExpiry;
}

export function createAppRuntime({ retry, staleTime }: AppRuntimeOptions = {}): AppRuntime {
  const sessionExpiry = createSessionExpiry();
  // Any lost Session lands here. A screen that can have the User sign in again does so where it
  // is, and keeps what they typed. Otherwise everything cached for the old Session is dropped and
  // the User sent to /login, remembering where they were.
  const onUnauthenticated = () => {
    const { pathname, href } = router.state.location;
    if (pathname === '/login') {
      queryClient.clear();
      return;
    }
    if (sessionExpiry.expire()) {
      return;
    }
    // Clear only once the shell has gone: its still-mounted queries would otherwise
    // refetch straight back into the emptied cache. No question about unsaved input: with the
    // Session gone, staying on the page could not save it.
    void router
      .navigate({ to: '/login', search: { redirect: href }, ignoreBlocker: true })
      .then(() => {
        queryClient.clear();
      });
  };
  const queryClient = createAppQueryClient({ retry, staleTime, onUnauthenticated });
  const router = createAppRouter(queryClient);
  router.subscribe('onBeforeNavigate', noteNavigationFocus);
  router.history.subscribe(({ action }) => {
    noteArrival(router.history, action.type);
  });
  return { queryClient, router, sessionExpiry };
}
