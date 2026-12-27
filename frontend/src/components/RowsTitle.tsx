import { Typography } from 'antd';

import styles from './RowsTitle.module.css';

/** Names a second set of rows under a document's lines, on its form and its sheet alike. */
export function RowsTitle({ children }: { children: string }) {
  return (
    <Typography.Title level={2} className={styles.title ?? ''}>
      {children}
    </Typography.Title>
  );
}
