import { theme } from 'antd';
import type { ReactNode } from 'react';

import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { hasOwnData } from '../lib/queryState';
import { LoadFailed, type Retriable } from './LoadFailed';

interface LoadedContentProps {
  /** What is said when it cannot be loaded, which may depend on why. */
  message: string | ((failure: Error) => string);
  query: Parameters<typeof useLoadFailure>[0] & Retriable;
  children: ReactNode;
}

/**
 * The part of a page that comes from the server: what it shows, or why it could not be loaded.
 * What was loaded before stays beside the message; with nothing loaded there is nothing to show.
 */
export function LoadedContent({ message, query, children }: LoadedContentProps) {
  const { token } = theme.useToken();
  const failure = useLoadFailure(query);
  const keepFocus = useKeepFocusInPage();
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
      {(failure === null || hasOwnData(query)) && <div ref={keepFocus}>{children}</div>}
    </>
  );
}
