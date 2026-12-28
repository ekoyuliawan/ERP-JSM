import { FunnelIcon } from '@phosphor-icons/react/dist/csr/Funnel';
import { TrayIcon } from '@phosphor-icons/react/dist/csr/Tray';
import { ConfigProvider, Empty, Flex, theme } from 'antd';
import type { ReactNode } from 'react';

import { frameTheme } from '../theme';
import styles from './Page.module.css';
import { PageIcon } from './PageIcon';

interface PageProps {
  title: string;
  /** The page's buttons, which turn to a second line where they do not fit beside the title. */
  actions?: ReactNode;
  /**
   * False for a page that lays cards of its own on the layout's colour, with what stands at the
   * foot of the window below them, such as a document's form.
   */
  paper?: boolean;
  /** The figures a page leads with, which continue the frame under the title. */
  band?: ReactNode;
  children: ReactNode;
}

/**
 * A page behind a Session: its title and actions in the frame, its content on a sheet of paper.
 * The title stays whatever the content shows: a list loading or failed (ListContent), a failed load
 * (LoadFailed), or nothing to show (NoData).
 */
export function Page({ title, actions, paper = true, band, children }: PageProps) {
  return (
    <>
      <ConfigProvider theme={frameTheme}>
        <Flex
          wrap
          justify="space-between"
          align="center"
          gap="middle"
          rootClassName={styles.head ?? ''}
        >
          <div className={styles.name}>
            <PageIcon />
            <h1 className={styles.title}>{title}</h1>
          </div>
          {actions !== undefined && (
            <Flex wrap align="center" gap="small">
              {actions}
            </Flex>
          )}
        </Flex>
        {/* A component of its own, so what is in it reads the frame's variables. */}
        {band !== undefined && (
          <Flex vertical rootClassName={styles.band ?? ''}>
            {band}
          </Flex>
        )}
      </ConfigProvider>
      {paper ? (
        <div className={styles.sheet}>{children}</div>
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
  children?: ReactNode;
}

/**
 * What stands where there is nothing to show: nothing yet, or nothing the filters let through. One
 * icon of the theme's, not AntD's drawing, whose shadow this theme paints black.
 */
export function NoData({ filtered = false, small = false, children }: NoDataProps) {
  const { token } = theme.useToken();
  const Icon = filtered ? FunnelIcon : TrayIcon;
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
