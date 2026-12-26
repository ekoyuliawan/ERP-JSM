import { MutationCache, QueryCache, QueryClient, type QueryKey } from '@tanstack/react-query';

import { UnauthenticatedError } from './api/client';
import { PermissionDeniedError } from './api/errors';
import { queryKeys } from './queryKeys';

interface QueryClientOptions {
  retry?: number | false | undefined;
  staleTime?: number | undefined;
  onUnauthenticated: () => void;
}

export function createAppQueryClient({
  retry = 1,
  staleTime = 0,
  onUnauthenticated,
}: QueryClientOptions) {
  const handleError = (error: Error, queryKey?: QueryKey) => {
    if (error instanceof UnauthenticatedError) {
      onUnauthenticated();
    }
    // The Permissions changed after /me was read, and menus and buttons follow /me. A refusal of
    // /me itself is left alone: reading it again would be refused again, without end.
    if (error instanceof PermissionDeniedError && queryKey?.[0] !== queryKeys.me.all[0]) {
      // Not returned: a mutation would hold its error back until /me had answered.
      void queryClient.invalidateQueries({ queryKey: queryKeys.me.all });
    }
  };
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        handleError(error, query.queryKey);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        handleError(error);
      },
    }),
    defaultOptions: {
      queries: {
        // Retrying cannot bring back a lost Session or Permission.
        retry: (failureCount, error) =>
          !(error instanceof UnauthenticatedError || error instanceof PermissionDeniedError) &&
          retry !== false &&
          failureCount < retry,
        refetchOnWindowFocus: false,
        staleTime,
      },
    },
  });
  return queryClient;
}
