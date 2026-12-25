import { ConfigProvider, Form, theme } from 'antd';
import type { ReactNode } from 'react';

import { filterTheme } from '../theme';
import styles from './FilterRow.module.css';

/** The filter row of a list or a report, on the sheet above its table. */
export function FilterRow({ children }: { children: ReactNode }) {
  const { token } = theme.useToken();
  return (
    <ConfigProvider theme={filterTheme}>
      <Form
        layout="vertical"
        className={styles.filters ?? ''}
        style={{ marginBottom: token.marginMD }}
      >
        {children}
      </Form>
    </ConfigProvider>
  );
}
