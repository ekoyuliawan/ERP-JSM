import type { UseQueryResult } from '@tanstack/react-query';

import { NotFoundError } from './api/errors';

/** Whether the query holds what the server answered for it, not the previous page kept meanwhile. */
export function hasOwnData(query: Pick<UseQueryResult, 'data' | 'isPlaceholderData'>): boolean {
  return query.data !== undefined && !query.isPlaceholderData;
}

/**
 * The rows of a list's page. An empty page kept from the previous filter is no answer to this one,
 * so it is held back: a Table loading without rows shows no empty text.
 */
export function listRows<Item>(query: {
  data?: { items: Item[] } | undefined;
  isPlaceholderData: boolean;
}): Item[] | undefined {
  const rows = query.data?.items;
  return query.isPlaceholderData && rows?.length === 0 ? undefined : rows;
}

/**
 * What a document's page says when the document cannot be loaded, and what Coba lagi loads:
 * nothing for one that is gone, which loading again cannot bring back.
 */
export function documentFailure<Query>(
  error: Error,
  query: Query,
  text: { notFound: string; loadFailed: string },
): { message: string; retry: Query[] } {
  return error instanceof NotFoundError
    ? { message: text.notFound, retry: [] }
    : { message: text.loadFailed, retry: [query] };
}
