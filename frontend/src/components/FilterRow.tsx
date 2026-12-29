import { ConfigProvider, Form, theme } from 'antd';
import type { ReactNode } from 'react';

import { filterTheme } from '../theme';
import styles from './FilterRow.module.css';

/** The filter row of a list or a report, on the sheet above its table. */
export function FilterRow({ children, flush = false }: { children: ReactNode; flush?: boolean }) {
  const { token } = theme.useToken();
  return (
    <ConfigProvider theme={filterTheme}>
      <Form
        layout="vertical"
        className={styles.filters ?? ''}
        style={{ marginBottom: flush ? 0 : token.marginMD }}
      >
        {children}
      </Form>
    </ConfigProvider>
  );
}

/** A filter with no label of its own, level with the isian beside it, whose labels are above them. */
export function UnlabelledField({ children }: { children: ReactNode }) {
  // A label of one space keeps its place.
  return <Form.Item label={'\u00a0'}>{children}</Form.Item>;
}
