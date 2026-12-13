import { Link, type RegisteredRouter, type ValidateLinkOptions } from '@tanstack/react-router';
import { Alert, Flex, theme } from 'antd';
import type { ReactNode } from 'react';

interface UnavailableProps<
  TRouter extends RegisteredRouter = RegisteredRouter,
  TOptions = unknown,
> {
  /** Why the page cannot be shown. */
  message: string;
  /** Where the User goes back to, e.g. `{ to: '/sales/invoices' }`. */
  back: ValidateLinkOptions<TRouter, TOptions>;
  backLabel: string;
}

/** Why a document's page cannot be shown, with the way back to its list. */
export function Unavailable<TRouter extends RegisteredRouter, TOptions>(
  props: UnavailableProps<TRouter, TOptions>,
): ReactNode;
export function Unavailable({ message, back, backLabel }: UnavailableProps): ReactNode {
  const { token } = theme.useToken();
  return (
    <Flex vertical gap={token.marginMD}>
      <Alert type="error" showIcon title={message} />
      <Link {...back}>{backLabel}</Link>
    </Flex>
  );
}
