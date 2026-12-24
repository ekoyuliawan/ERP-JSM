import type { ReactNode } from 'react';

import styles from './SheetHead.module.css';

/** One of a document's own dates, terms, and references. */
export interface SheetFact {
  label: string;
  /** Left out while the document has none. */
  value: string | undefined;
}

/** The top of a document's sheet: who it is addressed to, if anyone, and beside them its facts. */
export function SheetHead({ party, facts }: { party?: ReactNode; facts: readonly SheetFact[] }) {
  return (
    <div className={party === undefined ? styles.factsOnly : styles.head}>
      {party}
      <dl className={styles.facts}>
        {facts.map(
          ({ label, value }) =>
            value !== undefined && (
              <div key={label} className={styles.fact}>
                <dt className={styles.label}>{label}</dt>
                <dd className={styles.value}>{value}</dd>
              </div>
            ),
        )}
      </dl>
    </div>
  );
}
