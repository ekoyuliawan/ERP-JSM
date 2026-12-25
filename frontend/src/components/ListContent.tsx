import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { hasOwnData, listRows } from '../lib/queryState';
import { LoadedContent } from './LoadedContent';

interface ListContentProps<Item> {
  /** What is said when the list cannot be loaded. */
  message: string;
  query: UseQueryResult<{ items: Item[] }>;
  /** False while the filters ask for what the server would reject, such as an inverted range. */
  asked?: boolean;
  /** The table, given what it shows of the query. */
  children: (shown: { dataSource: Item[] | undefined; loading: boolean }) => ReactNode;
}

/** The part of a list that comes from the server: its table, or why it could not be loaded. */
export function ListContent<Item>({
  message,
  query,
  asked = true,
  children,
}: ListContentProps<Item>) {
  return (
    <LoadedContent message={message} query={query}>
      {children({
        dataSource: asked ? listRows(query) : [],
        // Also while paused offline: a table that is not loading says it is empty.
        loading: asked && (query.isFetching || !hasOwnData(query)),
      })}
    </LoadedContent>
  );
}
