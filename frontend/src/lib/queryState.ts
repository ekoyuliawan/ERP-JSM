import type { UseQueryResult } from '@tanstack/react-query';

type LoadState = Pick<
  UseQueryResult,
  'data' | 'isError' | 'isPlaceholderData' | 'errorUpdateCount'
>;

/** Whether the query holds what the server answered for it, not the previous page kept meanwhile. */
export function hasOwnData(query: LoadState): boolean {
  return query.data !== undefined && !query.isPlaceholderData;
}

/**
 * Whether the last load of a query failed, also while the load after it runs. TanStack Query drops
 * the error of a query without data when it loads it again, which would take away the message and
 * its Coba lagi button, and the focus with them.
 */
export function loadFailed(query: LoadState): boolean {
  return query.isError || (query.errorUpdateCount > 0 && !hasOwnData(query));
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
