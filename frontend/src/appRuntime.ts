import type { QueryClient } from '@tanstack/react-query';

import { createAppQueryClient } from './lib/queryClient';
import { type AppRouter, createAppRouter } from './router';

interface AppRuntimeOptions {
  retry?: number | false;
}

/** The query cache and router of one running app; they share the lost-Session handling. */
export interface AppRuntime {
  queryClient: QueryClient;
  router: AppRouter;
}

export function createAppRuntime({ retry }: AppRuntimeOptions = {}): AppRuntime {
  // Any lost Session lands here: drop everything cached for the old Session and send the
  // User to /login, remembering where they were.
  const onUnauthenticated = () => {
    const { pathname, href } = router.state.location;
    queryClient.clear();
    if (pathname !== '/login') {
      void router.navigate({ to: '/login', search: { redirect: href } });
    }
  };
  const queryClient = createAppQueryClient({ retry, onUnauthenticated });
  const router = createAppRouter(queryClient);
  return { queryClient, router };
}
