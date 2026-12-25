import type { UseQueryResult } from '@tanstack/react-query';
import { Alert, Button, Flex, theme } from 'antd';
import type { CSSProperties, ReactNode } from 'react';

import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { messages } from '../lib/messages';

export type Retriable = Pick<UseQueryResult, 'isFetching' | 'refetch'>;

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

/** A failed load: why, and Coba lagi, which stays on screen, busy, while it loads again. */
export function LoadFailed({ message, retry = [], children, style }: LoadFailedProps) {
  const { token } = theme.useToken();
  const keepFocus = useKeepFocusInPage();
  return (
    <div ref={keepFocus} style={style}>
      <Flex vertical gap={token.marginSM}>
        <Alert type="error" showIcon title={message} />
        {(retry.length > 0 || children !== undefined) && (
          <Flex align="center" gap={token.marginMD}>
            {retry.length > 0 && (
              <Button
                loading={retry.some(({ isFetching }) => isFetching)}
                onClick={() => {
                  for (const query of retry) {
                    void query.refetch();
                  }
                }}
              >
                {messages.retry}
              </Button>
            )}
            {children}
          </Flex>
        )}
      </Flex>
    </div>
  );
}
