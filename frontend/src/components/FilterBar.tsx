import type { ReactNode } from 'react';

import styles from './ReportPage.module.css';

/** The row of a page's filters, as a report has them. */
export function FilterBar({ children }: { children: ReactNode }) {
  return <div className={styles.bar}>{children}</div>;
}
