import type { UseQueryResult } from '@tanstack/react-query';
import { theme } from 'antd';
import type { ReactNode } from 'react';

import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { hasOwnData, listRows } from '../lib/queryState';
import { LoadFailed } from './LoadFailed';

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
  const { token } = theme.useToken();
  const failed = useLoadFailure(query) !== null;
  const keepFocus = useKeepFocusInPage();
  return (
    <>
      {failed && (
        <LoadFailed message={message} retry={[query]} style={{ marginBottom: token.marginMD }} />
      )}
      {/* A table with nothing loaded would claim there is nothing to list. */}
      {(!failed || hasOwnData(query)) && (
        <div ref={keepFocus}>
          {children({
            dataSource: asked ? listRows(query) : [],
            // Also while paused offline: a table that is not loading says it is empty.
            loading: asked && (query.isFetching || !hasOwnData(query)),
          })}
        </div>
      )}
    </>
  );
}
