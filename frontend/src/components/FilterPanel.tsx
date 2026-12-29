import { ConfigProvider, Form } from 'antd';
import type { ReactNode } from 'react';

import { filterTheme } from '../theme';
import styles from './FilterPanel.module.css';

/** The isian of a panel of filters, one under the other, each under its label. */
export function FilterPanel({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider theme={filterTheme}>
      <Form layout="vertical" className={styles.fields ?? ''}>
        {children}
      </Form>
    </ConfigProvider>
  );
}
