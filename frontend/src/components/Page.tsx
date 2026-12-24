import { FilterOutlined } from '@ant-design/icons';
import { Card, ConfigProvider, Empty, Flex, Spin } from 'antd';
import type { ReactNode } from 'react';

import { frameTheme } from '../theme';
import styles from './Page.module.css';

interface PageProps {
  title: string;
  /** The page's buttons, which turn to a second line where they do not fit beside the title. */
  actions?: ReactNode;
  /** The title stays while the page waits for what it cannot be drawn without. */
  loading?: boolean;
  children: ReactNode;
}

/**
 * A page behind a Session: its title and actions in the frame, its content on a light sheet. A
 * part that failed to load says so with LoadFailed, and one with nothing to show with NoData.
 */
export function Page({ title, actions, loading = false, children }: PageProps) {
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
      <Card>
        {loading ? (
          <Flex justify="center">
            <Spin />
          </Flex>
        ) : (
          children
        )}
      </Card>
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
