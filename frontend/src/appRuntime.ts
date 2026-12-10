import { createAppQueryClient } from './lib/queryClient';
import { createAppRouter } from './router';

interface AppRuntimeOptions {
  retry?: number | false;
}

export type AppRuntime = ReturnType<typeof createAppRuntime>;

export function createAppRuntime({ retry }: AppRuntimeOptions = {}) {
  // Any lost Session lands here: drop everything cached for the old Session and send the
  // User to /login, remembering where they were.
  const onUnauthenticated = () => {
    const { pathname, href } = router.state.location;
    queryClient.clear();
    if (pathname !== '/login') {
      void router.navigate({ to: '/login', search: { redirect: href } });
    }
  };
  const queryClient =
    retry === undefined
      ? createAppQueryClient({ onUnauthenticated })
      : createAppQueryClient({ retry, onUnauthenticated });
  const router = createAppRouter(queryClient);
  return { queryClient, router };
}
