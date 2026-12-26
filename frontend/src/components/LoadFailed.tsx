import type { UseQueryResult } from '@tanstack/react-query';
import { Alert, Button, Flex, theme } from 'antd';
import { type CSSProperties, type ReactNode, useCallback, useState } from 'react';

import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';

export type Retriable = Pick<UseQueryResult, 'error' | 'isFetching' | 'refetch'>;

/** Why a load failed, and what Coba lagi loads. */
export interface LoadFailure {
  message: string;
  retry: readonly Retriable[];
}

interface LoadFailedProps {
  /** Why nothing, or nothing newer, is shown. */
  message: string;
  /** The queries Coba lagi loads again; none when loading again cannot help. */
  retry?: readonly Retriable[] | undefined;
  /** Beside the button, e.g. the way back to the list. */
  children?: ReactNode;
  style?: CSSProperties;
}

/**
 * A failed load: why, and inside that message Coba lagi, which stays on screen, busy, while it
 * loads again. A query refused for lack of permission is not asked again; when all of them were,
 * the permission message stands in for the caller's.
 */
export function LoadFailed({ message, retry = [], children, style }: LoadFailedProps) {
  const { token } = theme.useToken();
  const keepFocus = useKeepFocusInPage();
  const keepOnMessage = useKeepFocusOnMessage();
  const denied = useDenied(retry);
  const retriable = retry.filter((query) => !denied.has(query.refetch));
  const allDenied = retry.length > 0 && retriable.length === 0;
  const actions = (retriable.length > 0 || children !== undefined) && (
    <Flex wrap align="center" gap={token.marginSM}>
      {retriable.length > 0 && (
        <span ref={keepOnMessage}>
          <Button
            size="small"
            loading={retriable.some(({ isFetching }) => isFetching)}
            onClick={() => {
              for (const query of retriable) {
                void query.refetch();
              }
            }}
          >
            {messages.retry}
          </Button>
        </span>
      )}
      {children}
    </Flex>
  );
  return (
    <div ref={keepFocus} style={style} tabIndex={-1} data-load-failed>
      <Alert
        type="error"
        showIcon
        title={allDenied ? messages.noPermission : message}
        action={actions}
      />
    </div>
  );
}

/**
 * The queries refused for lack of permission, by their `refetch`. TanStack Query drops the error of
 * a query without data while it loads it again, so a refusal is kept until that load ends.
 */
function useDenied(queries: readonly Retriable[]): ReadonlySet<Retriable['refetch']> {
  const [seen, setSeen] = useState<ReadonlySet<Retriable['refetch']>>(new Set());
  const denied = new Set(
    queries
      .filter(
        ({ error, isFetching, refetch }) =>
          error instanceof PermissionDeniedError ||
          (error === null && isFetching && seen.has(refetch)),
      )
      .map(({ refetch }) => refetch),
  );
  if (denied.size !== seen.size || [...denied].some((refetch) => !seen.has(refetch))) {
    setSeen(denied);
  }
  return denied;
}

/** A ref for Coba lagi: should it leave while its message stays, the message takes the focus. */
function useKeepFocusOnMessage() {
  return useCallback((button: HTMLElement | null) => {
    const message = button?.closest<HTMLElement>('[data-load-failed]');
    return () => {
      if (button?.contains(document.activeElement)) {
        message?.focus({ preventScroll: true });
      }
    };
  }, []);
}
