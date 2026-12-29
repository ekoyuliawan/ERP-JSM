import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { type Entity, invalidateEntity } from '../lib/queryKeys';

/**
 * For a link that opens a master's page in another tab, where one is added: once the User is back
 * on this one, what offers that master is asked for again.
 */
export function useRefreshOnReturn(entity: Entity): () => void {
  const queryClient = useQueryClient();
  return useCallback(() => {
    window.addEventListener('focus', () => void invalidateEntity(queryClient, entity), {
      once: true,
    });
  }, [queryClient, entity]);
}
