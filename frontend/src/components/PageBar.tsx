import type { ReactNode } from 'react';

import styles from './ListBar.module.css';
import { PrintedChoices } from './PrintedChoices';

/** The row under the head of a page as tall as the window, such as what narrows its table. */
export function PageBar({
  choices = [],
  end,
  children,
}: {
  /** What was chosen in it, in words, for paper. */
  choices?: readonly (string | false | undefined)[];
  /** What stands at the far end of the row, such as a search beside tabs. */
  end?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <div className={styles.bar}>
        {children}
        {end !== undefined && <div className={styles.controls}>{end}</div>}
      </div>
      <PrintedChoices choices={choices} />
    </>
  );
}
