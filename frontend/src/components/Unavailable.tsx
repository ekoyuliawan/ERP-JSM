import { Link, type RegisteredRouter, type ValidateLinkOptions } from '@tanstack/react-router';
import { Card, Flex, Spin, theme } from 'antd';
import type { ReactNode } from 'react';

import { LoadFailed, type Retriable } from './LoadFailed';

/** The card of a document's page that has nothing to show yet, under its title. */
function TitledCard({ title, children }: { title: string; children: ReactNode }) {
  const { token } = theme.useToken();
  return (
    <Card title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{title}</h1>}>
      {children}
    </Card>
  );
}

/** A document's page while it loads. */
export function Loading({ title }: { title: string }) {
  return (
    <TitledCard title={title}>
      <Flex justify="center">
        <Spin />
      </Flex>
    </TitledCard>
  );
}

interface UnavailableProps<
  TRouter extends RegisteredRouter = RegisteredRouter,
  TOptions = unknown,
> {
  title: string;
  /** Why the page cannot be shown. */
  message: string;
  /** The queries Coba lagi loads again; none when loading again cannot help. */
  retry?: readonly Retriable[];
  /** Where the User goes back to, e.g. `{ to: '/sales/invoices' }`. */
  back: ValidateLinkOptions<TRouter, TOptions>;
  backLabel: string;
}

/** Why a document's page cannot be shown, with the way back to its list. */
export function Unavailable<TRouter extends RegisteredRouter, TOptions>(
  props: UnavailableProps<TRouter, TOptions>,
): ReactNode;
export function Unavailable({
  title,
  message,
  retry,
  back,
  backLabel,
}: UnavailableProps): ReactNode {
  return (
    <TitledCard title={title}>
      <LoadFailed message={message} retry={retry}>
        <Link {...back}>{backLabel}</Link>
      </LoadFailed>
    </TitledCard>
  );
}
