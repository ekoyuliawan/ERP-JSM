import type { ReactNode } from 'react';

import { PrintedChoices } from './PrintedChoices';
import styles from './ReportPage.module.css';

/** The row of a page's filters, as a report has them. */
export function FilterBar({
  choices = [],
  children,
}: {
  /** What was chosen in them, in words, for paper. */
  choices?: readonly (string | false | undefined)[];
  children: ReactNode;
}) {
  return (
    <>
      <div className={styles.bar}>{children}</div>
      <PrintedChoices choices={choices} />
    </>
  );
}
