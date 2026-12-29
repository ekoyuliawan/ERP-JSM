import type { ReactNode } from 'react';

import styles from './ListBar.module.css';

/** The row under the head of a page as tall as the window, such as what narrows its table. */
export function PageBar({ children }: { children: ReactNode }) {
  return <div className={styles.bar}>{children}</div>;
}
