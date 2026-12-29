import { Typography } from 'antd';
import type { ReactNode } from 'react';

import styles from './PartHead.module.css';

/** Names one of the tables that share a box, such as a Fiscal Year over its months. */
export function PartHead({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className={styles.head}>
      <Typography.Title level={2}>{title}</Typography.Title>
      {children}
    </div>
  );
}
