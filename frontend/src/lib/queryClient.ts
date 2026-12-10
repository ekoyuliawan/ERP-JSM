import { QueryClient } from '@tanstack/react-query';

interface QueryDefaults {
  retry?: boolean | number;
}

export function createAppQueryClient({ retry = 1 }: QueryDefaults = {}) {
  return new QueryClient({
    defaultOptions: { queries: { retry, refetchOnWindowFocus: false } },
  });
}
