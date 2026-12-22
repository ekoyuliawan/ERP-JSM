import type { UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';

import { hasOwnData } from '../lib/queryState';

type LoadState = Pick<UseQueryResult, 'data' | 'error' | 'isPlaceholderData' | 'errorUpdateCount'>;

/**
 * Why the last load of a query failed, kept while the load after it runs: TanStack Query drops the
 * error of a query without data when it loads it again, which would take away the message and its
 * Coba lagi button. A load that follows a failure from before this page opened is just loading.
 */
export function useLoadFailure(query: LoadState): Error | null {
  const [seen, setSeen] = useState(query.error);
  if (query.error !== null && query.error !== seen) {
    setSeen(query.error);
  }
  if (query.error !== null) {
    return query.error;
  }
  // The count is the query's own, so a failure seen on another page or filter does not carry over.
  return query.errorUpdateCount > 0 && !hasOwnData(query) ? seen : null;
}
