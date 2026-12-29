import { useRouter } from '@tanstack/react-router';
import { useEffect, useMemo } from 'react';

import { rememberOpened } from '../lib/recentlyOpened';
import { useMe } from './useAuth';

/**
 * Keeps what the page shows, such as a document by its number, among what Ctrl K offers as opened
 * last. `id` is what the page shows, so its address is read again only when that changes; nothing
 * is kept until there is a `name`.
 */
export function useRememberOpened(id: string | undefined, name: string | undefined): void {
  const router = useRouter();
  const userId = useMe().data?.id;
  // Read with the id, not on every render: a page being left still renders under the next address.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const path = useMemo(() => router.state.location.pathname, [router, id]);
  useEffect(() => {
    if (userId !== undefined && id !== undefined && name !== undefined) {
      rememberOpened(userId, { path, name });
    }
  }, [userId, id, name, path]);
}
