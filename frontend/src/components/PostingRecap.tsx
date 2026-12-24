import { Fragment, type ReactNode } from 'react';

import styles from './PostingRecap.module.css';

export interface RecapRow {
  label: string;
  value: ReactNode;
}

/** What a question about Posting reads back of the document, then what saying yes does. */
export function PostingRecap({ rows, help }: { rows: readonly RecapRow[]; help: string }) {
  return (
    <div className={styles.recap}>
      <dl className={styles.facts}>
        {rows.map(({ label, value }) => (
          <Fragment key={label}>
            <dt className={styles.label}>{label}</dt>
            <dd className={styles.value}>{value}</dd>
          </Fragment>
        ))}
      </dl>
      <div>{help}</div>
    </div>
  );
}
