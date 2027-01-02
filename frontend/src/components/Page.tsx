import { FunnelIcon } from '@phosphor-icons/react/dist/csr/Funnel';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { TrayIcon } from '@phosphor-icons/react/dist/csr/Tray';
import { Empty, Flex, theme } from 'antd';
import type { ReactNode } from 'react';

import { CenteredNotice } from './CenteredNotice';
import styles from './Page.module.css';
import pageHead from './PageHead.module.css';

interface PageProps {
  title: string;
  /** What is said of the subject beside its title, such as how many use it or where it stands. */
  note?: ReactNode;
  /** What searches the page's content, which stands beside the title. */
  search?: ReactNode;
  /** The page's buttons, which turn to a second line where they do not fit beside the title. */
  actions?: ReactNode;
  /**
   * False for a page that lays cards of its own on the layout's colour, with what stands at the
   * foot of the window below them, such as a document's form.
   */
  paper?: boolean;
  /**
   * From 1024px as tall as the window: the sheet takes what the title leaves, to the page's edges,
   * and one part of it scrolls by itself, such as the rows of a list.
   */
  fill?: boolean;
  /** The figures a page leads with, which continue its head under the title. */
  band?: ReactNode;
  children: ReactNode;
}

/**
 * A page behind a Session: its title and actions on the canvas, its content on a sheet of paper as
 * wide as the page (`data-sheet`, which AppShell paints). The title stays whatever the content shows: a list loading or failed (ListContent), a failed load
 * (LoadFailed), or nothing to show (NoData).
 */
export function Page({
  title,
  note,
  search,
  actions,
  paper = true,
  fill = false,
  band,
  children,
}: PageProps) {
  const heading =
    // False is what `note={isKnown && …}` gives while there is nothing to say.
    note === undefined || note === false ? (
      <h1 className={styles.title}>{title}</h1>
    ) : (
      <div className={styles.named}>
        <h1 className={styles.title}>{title}</h1>
        <span className={styles.note}>{note}</span>
      </div>
    );
  return (
    <>
      <Flex
        wrap
        justify="space-between"
        align="center"
        gap="middle"
        rootClassName={`${pageHead.head ?? ''} ${styles.head ?? ''}`}
      >
        {search === undefined ? (
          heading
        ) : (
          <Flex wrap align="center" gap="large" className={styles.searched ?? ''}>
            {heading}
            {search}
          </Flex>
        )}
        {actions !== undefined && (
          <Flex wrap align="center" gap="small" className={styles.actions ?? ''}>
            {actions}
          </Flex>
        )}
      </Flex>
      {band !== undefined && (
        <Flex vertical rootClassName={styles.band ?? ''}>
          {band}
        </Flex>
      )}
      {paper ? (
        <div data-sheet={fill ? 'fill' : ''} className={fill ? styles.fill : undefined}>
          {children}
        </div>
      ) : (
        <div data-stage="" className={styles.stage}>
          {children}
        </div>
      )}
    </>
  );
}

interface NoDataProps {
  filtered?: boolean;
  /** Inside a control, such as the choices of a select, where it keeps less room around it. */
  small?: boolean;
  /**
   * Its sentence quotes what the User typed, which may be long and have no space: it wraps at any
   * letter and gives a table no width of its own, which would push the columns off the page.
   */
  quoting?: boolean;
  /** A search found nothing: the magnifier of a list's search, with what to do about it. */
  searched?: { hint: string; action: ReactNode };
  children?: ReactNode;
}

/**
 * What stands where there is nothing to show: nothing yet, or nothing the filters let through. One
 * icon of the theme's, not AntD's drawing, whose shadow this theme paints black.
 */
export function NoData({
  filtered = false,
  small = false,
  quoting = false,
  searched,
  children,
}: NoDataProps) {
  const { token } = theme.useToken();
  const Icon = searched ? MagnifyingGlassIcon : filtered ? FunnelIcon : TrayIcon;
  // What says why there is nothing looks as it does in place of the rows of a list.
  if (!small && children !== undefined) {
    const said = (
      <CenteredNotice Icon={Icon} {...searched}>
        {children}
      </CenteredNotice>
    );
    return quoting ? <div className={styles.quoting}>{said}</div> : said;
  }
  return (
    <Empty
      // AntD keeps the height of its drawing, which the one icon leaves mostly blank.
      styles={{ image: { height: 'auto' } }}
      {...(small && { style: { marginBlock: token.marginXS } })}
      image={<Icon aria-hidden size="1em" className={styles.emptyIcon} />}
      description={children}
    />
  );
}
