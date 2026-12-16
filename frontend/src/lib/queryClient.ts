import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

import { UnauthenticatedError } from './api/client';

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
  const handleError = (error: Error) => {
    if (error instanceof UnauthenticatedError) {
      onUnauthenticated();
    }
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError: handleError }),
    mutationCache: new MutationCache({ onError: handleError }),
    defaultOptions: {
      queries: {
        // Retrying cannot bring a lost Session back.
        retry: (failureCount, error) =>
          !(error instanceof UnauthenticatedError) && retry !== false && failureCount < retry,
        refetchOnWindowFocus: false,
        staleTime,
      },
    },
  });
}
