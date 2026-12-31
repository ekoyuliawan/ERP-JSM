import type { ReactNode } from 'react';

import styles from './ChoiceLine.module.css';

/**
 * Three choices on one line where the card has room. A narrow card wraps the last one, so `wide`,
 * whose note is the longest and which takes more of the line, stays as high as `first`.
 */
export function ChoiceLine({
  first,
  wide,
  last,
}: {
  first: ReactNode;
  wide: ReactNode;
  last: ReactNode;
}) {
  return (
    <div className={styles.line}>
      <div className={styles.choice}>{first}</div>
      <div className={styles.wide}>{wide}</div>
      <div className={styles.choice}>{last}</div>
    </div>
  );
}
