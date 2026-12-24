import { FilterOutlined } from '@ant-design/icons';
import { Card, ConfigProvider, Empty, Flex } from 'antd';
import type { ReactNode } from 'react';

import { frameTheme } from '../theme';
import styles from './Page.module.css';

interface PageProps {
  title: string;
  /** The page's buttons, which turn to a second line where they do not fit beside the title. */
  actions?: ReactNode;
  children: ReactNode;
}

/**
 * A page behind a Session: its title and actions in the frame, its content on a light sheet. The
 * title stays whatever the content shows: a list loading or failed (ListContent), a failed load
 * (LoadFailed), or nothing to show (NoData).
 */
export function Page({ title, actions, children }: PageProps) {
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
          <h1 className={styles.title}>{title}</h1>
          {actions !== undefined && (
            <Flex wrap gap="small">
              {actions}
            </Flex>
          )}
        </Flex>
      </ConfigProvider>
      <Card>{children}</Card>
    </>
  );
}

/** What stands where there is nothing to show: nothing yet, or nothing the filters let through. */
export function NoData({ filtered, children }: { filtered: boolean; children: ReactNode }) {
  return (
    <Empty
      // AntD keeps the height of its drawing, which the one icon leaves mostly blank.
      {...(filtered && { styles: { image: { height: 'auto' } } })}
      image={
        filtered ? (
          <FilterOutlined aria-hidden className={styles.filtered} />
        ) : (
          Empty.PRESENTED_IMAGE_SIMPLE
        )
      }
      description={children}
    />
  );
}
