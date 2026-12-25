import { Flex, Spin, theme } from 'antd';
import type { ReactNode } from 'react';

import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { hasOwnData } from '../lib/queryState';
import { LoadFailed, type Retriable } from './LoadFailed';

/** A query that can fail and be asked again. */
export type FailableQuery = Parameters<typeof useLoadFailure>[0] & Retriable;

interface LoadedContentProps {
  /** What is said when it cannot be loaded, which may depend on why. */
  message: string | ((failure: Error) => string);
  query: FailableQuery & { isFetching: boolean };
  /** What it holds, told whether that is still being loaded. */
  children: (loading: boolean) => ReactNode;
}

/**
 * The part of a page that comes from the server: what it shows, or why it could not be loaded.
 * What was loaded before stays beside the message; with nothing loaded there is nothing to show.
 */
export function LoadedContent({ message, query, children }: LoadedContentProps) {
  const { token } = theme.useToken();
  const failure = useLoadFailure(query);
  const keepFocus = useKeepFocusInPage();
  // Also while paused offline: a table that is not loading says it is empty.
  const loading = query.isFetching || !hasOwnData(query);
  return (
    <>
      {failure !== null && (
        <LoadFailed
          message={typeof message === 'string' ? message : message(failure)}
          retry={[query]}
          style={{ marginBottom: token.marginMD }}
        />
      )}
      {/* A table with nothing loaded would claim there is nothing to show. */}
      {(failure === null || hasOwnData(query)) && <div ref={keepFocus}>{children(loading)}</div>}
    </>
  );
}

/** The same, for what is drawn only once it has arrived, with a spinner until then. */
export function LoadedData<Data>({
  message,
  query,
  children,
}: {
  message: LoadedContentProps['message'];
  query: LoadedContentProps['query'] & { data: Data | undefined };
  children: (data: Data) => ReactNode;
}) {
  return (
    <LoadedContent message={message} query={query}>
      {() =>
        query.data === undefined ? (
          <Flex justify="center">
            <Spin />
          </Flex>
        ) : (
          children(query.data)
        )
      }
    </LoadedContent>
  );
}
