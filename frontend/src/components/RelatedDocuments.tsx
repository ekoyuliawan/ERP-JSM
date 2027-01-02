import type { ReactNode } from 'react';

import type { DocumentPage } from '../lib/sourceDocuments';
import { Amount } from './Amount';
import { DocumentNumber } from './DocumentNumber';
import styles from './RelatedDocuments.module.css';
import { SideSection } from './SideSection';

/** One document beside a sheet. */
export interface RelatedDocument {
  id: string;
  page: DocumentPage;
  number: string;
  /** Under the number, e.g. its date. */
  detail: string;
  /** What it amounts to here, as formatAmount writes it. */
  value?: string;
  note?: ReactNode;
}

function Entry({ page, number, detail, value, note }: RelatedDocument) {
  return (
    <li className={styles.entry}>
      <DocumentNumber page={page} className={styles.number}>
        {number}
      </DocumentNumber>
      <span className={styles.detail}>{detail}</span>
      {value !== undefined && (
        <span className={styles.amount}>
          <Amount shown={value} />
        </span>
      )}
      {note !== undefined && <span className={styles.note}>{note}</span>}
    </li>
  );
}

/** The documents of one kind a document relates to, or `empty` when there are none. */
export function RelatedDocuments({
  title,
  help,
  empty,
  entries,
  waiting = [],
  foot,
}: {
  title: string;
  help?: string;
  empty?: string;
  entries: readonly RelatedDocument[];
  /** Under the entries or `empty`: those that do not count yet. */
  waiting?: readonly RelatedDocument[];
  foot?: ReactNode;
}) {
  return (
    <SideSection title={title} foot={foot}>
      {help !== undefined && <p className={styles.help}>{help}</p>}
      {entries.length === 0 ? (
        <span className={styles.secondary}>{empty}</span>
      ) : (
        <ul className={styles.entries}>
          {entries.map((entry) => (
            <Entry key={entry.id} {...entry} />
          ))}
        </ul>
      )}
      {waiting.length > 0 && (
        <ul className={`${styles.entries ?? ''} ${styles.waiting ?? ''}`}>
          {waiting.map((entry) => (
            <Entry key={entry.id} {...entry} />
          ))}
        </ul>
      )}
    </SideSection>
  );
}
