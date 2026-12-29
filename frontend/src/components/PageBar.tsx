import type { ReactNode } from 'react';

import styles from './ListBar.module.css';
import { PrintedChoices } from './PrintedChoices';

/** The row under the head of a page as tall as the window, such as what narrows its table. */
export function PageBar({
  choices = [],
  children,
}: {
  /** What was chosen in it, in words, for paper. */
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
