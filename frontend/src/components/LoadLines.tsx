import type { UseQueryResult } from '@tanstack/react-query';
import { Button, Flex, Typography, theme } from 'antd';

import { useLoadFailure } from '../hooks/useLoadFailure';
import { LoadFailed } from './LoadFailed';

interface LoadLinesProps<Item> {
  /** The id of the help text that describes the button. */
  helpId: string;
  label: string;
  help: string;
  /** What the lines are filled from. */
  query: UseQueryResult<Item[]>;
  failedText: string;
  emptyText: string;
  onLoad: (items: Item[]) => void;
}

/**
 * The button that fills a document's lines from a server's answer, with what that answer has to
 * say. It waits for the answer, so lines already filled are never replaced for lack of one; a
 * failed load offers Coba lagi, which loads the answer and leaves the lines alone.
 */
export function LoadLines<Item>({
  helpId,
  label,
  help,
  query,
  failedText,
  emptyText,
  onLoad,
}: LoadLinesProps<Item>) {
  const { token } = theme.useToken();
  const failed = useLoadFailure(query) !== null;
  const { data, isFetching } = query;
  return (
    <Flex vertical gap={token.marginXXS} style={{ marginBottom: token.margin }}>
      <Flex gap={token.marginXS} align="center" wrap>
        <Button
          aria-describedby={helpId}
          disabled={data === undefined || isFetching}
          onClick={() => {
            if (data !== undefined) {
              onLoad(data);
            }
          }}
        >
          {label}
        </Button>
        <Typography.Text id={helpId} type="secondary">
          {help}
        </Typography.Text>
      </Flex>
      {failed && <LoadFailed message={failedText} retry={[query]} />}
      {!failed && data?.length === 0 && (
        <Typography.Text type="warning" role="status">
          {emptyText}
        </Typography.Text>
      )}
    </Flex>
  );
}
