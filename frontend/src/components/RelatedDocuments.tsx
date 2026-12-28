import type { Icon as PhosphorIcon } from '@phosphor-icons/react';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import type { Destination } from '../lib/sourceDocuments';
import { Amount } from './Amount';
import styles from './RelatedDocuments.module.css';
import { SideSection } from './SideSection';

/** One document beside a sheet. */
export interface RelatedDocument {
  id: string;
  icon: PhosphorIcon;
  link: Destination;
  number: string;
  /** Under the number, e.g. its date. */
  detail: string;
  /** What it amounts to here, as formatAmount writes it. */
  value?: string;
  note?: ReactNode;
}

function Entry({ icon: Icon, link, number, detail, value, note }: RelatedDocument) {
  return (
    <li className={styles.entry}>
      <Icon aria-hidden className={styles.icon} />
      <Link {...link} className={styles.number}>
        {number}
      </Link>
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
  Icon,
  help,
  empty,
  entries,
}: {
  title: string;
  Icon: PhosphorIcon;
  help?: string;
  empty?: string;
  entries: readonly RelatedDocument[];
}) {
  return (
    <SideSection title={title} Icon={Icon}>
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
    </SideSection>
  );
}
