import type { ReactNode } from 'react';

import styles from './ReportSheet.module.css';

/** A warning over a report's table, set in from the edges the table runs to. */
export function ReportNotice({ children }: { children: ReactNode }) {
  return <div className={styles.notice}>{children}</div>;
}
