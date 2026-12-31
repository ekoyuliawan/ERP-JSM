import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning';
import { Fragment, type ReactNode } from 'react';

import styles from './PostingRecap.module.css';

export interface RecapRow {
  label: string;
  value: ReactNode;
}

interface PostingRecapProps {
  rows: readonly RecapRow[];
  /** What is left to look at, said again because the question covers where it stands. */
  warning?: string | undefined;
  help: string;
}

/** What a question about Posting reads back of the document, then what saying yes does. */
export function PostingRecap({ rows, warning, help }: PostingRecapProps) {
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
      {warning !== undefined && (
        <p className={styles.warning}>
          <WarningIcon aria-hidden weight="fill" className={styles.mark} />
          <span>{warning}</span>
        </p>
      )}
      <div>{help}</div>
    </div>
  );
}
