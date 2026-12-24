import { Link, type RegisteredRouter, type ValidateLinkOptions } from '@tanstack/react-router';
import { Card, Flex, Spin, theme } from 'antd';
import type { ReactNode } from 'react';

import { LoadFailed, type Retriable } from './LoadFailed';
import { Page } from './Page';

/**
 * The card of a document's page that has nothing to show yet, under its title; `framed` puts the
 * title in the frame, as on the page it stands in for.
 */
function TitledCard({
  title,
  framed = false,
  children,
}: {
  title: string;
  framed?: boolean;
  children: ReactNode;
}) {
  const { token } = theme.useToken();
  if (framed) {
    return (
      <Page title={title} paper={false}>
        <Card>{children}</Card>
      </Page>
    );
  }
  return (
    <Card title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{title}</h1>}>
      {children}
    </Card>
  );
}

export function Loading({ title, framed = false }: { title: string; framed?: boolean }) {
  return (
    <TitledCard title={title} framed={framed}>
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
  framed?: boolean;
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
  framed = false,
  message,
  retry,
  back,
  backLabel,
}: UnavailableProps): ReactNode {
  return (
    <TitledCard title={title} framed={framed}>
      <LoadFailed message={message} retry={retry}>
        <Link {...back}>{backLabel}</Link>
      </LoadFailed>
    </TitledCard>
  );
}
