import { ConfigProvider, Form } from 'antd';
import type { ReactNode } from 'react';

import { filterTheme, groupedFilterTheme } from '../theme';
import styles from './FilterPanel.module.css';

/** The isian of a panel of filters, one under the other, each under its label. */
export function FilterPanel({
  children,
  grouped = false,
  title,
  foot,
}: {
  children: ReactNode;
  /** Written over the isian, on the same left edge as their labels. */
  title?: string;
  /** The buttons at its foot, in the band a dialog ends with. */
  foot?: ReactNode;
  /** Its parts are groups of choices, each title standing clear of its first one. */
  grouped?: boolean;
}) {
  return (
    <ConfigProvider theme={grouped ? groupedFilterTheme : filterTheme}>
      <Form
        layout="vertical"
        className={`${styles.fields ?? ''} ${grouped ? (styles.grouped ?? '') : ''}`}
      >
        {title !== undefined && <div className={styles.title}>{title}</div>}
        {children}
        {foot !== undefined && <div className={styles.foot}>{foot}</div>}
      </Form>
    </ConfigProvider>
  );
}
