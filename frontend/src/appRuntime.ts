import type { QueryClient } from '@tanstack/react-query';

import { createAppQueryClient } from './lib/queryClient';
import { type AppRouter, createAppRouter } from './router';

interface AppRuntimeOptions {
  retry?: number | false;
  // Tests raise it so a cache that is only fresh because it expires at once cannot pass.
  staleTime?: number | undefined;
}

/** The query cache and router of one running app; they share the lost-Session handling. */
export interface AppRuntime {
  queryClient: QueryClient;
  router: AppRouter;
}

export function createAppRuntime({ retry, staleTime }: AppRuntimeOptions = {}): AppRuntime {
  // Any lost Session lands here: drop everything cached for the old Session and send the
  // User to /login, remembering where they were.
  const onUnauthenticated = () => {
    const { pathname, href } = router.state.location;
    if (pathname === '/login') {
      queryClient.clear();
      return;
    }
    // Clear only once the shell has gone: its still-mounted queries would otherwise
    // refetch straight back into the emptied cache.
    void router.navigate({ to: '/login', search: { redirect: href } }).then(() => {
      queryClient.clear();
    });
  };
  const queryClient = createAppQueryClient({ retry, staleTime, onUnauthenticated });
  const router = createAppRouter(queryClient);
  return { queryClient, router };
}
