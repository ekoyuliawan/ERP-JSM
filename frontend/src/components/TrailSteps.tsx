import type { Icon } from '@phosphor-icons/react';

import { formatDateTime } from '../lib/dates';
import styles from './TrailSteps.module.css';

/** One thing that happened to a record: what, when, and who, with what was said of it. */
export interface TrailStep {
  Icon: Icon;
  label: string;
  /** The API timestamp. */
  at: string;
  by: string;
  notes?: readonly string[] | undefined;
}

/**
 * The history beside a record, on a document, a master, and a Tanda Terima Faktur alike: the
 * step's name with its time, the User under it, then why.
 */
export function TrailSteps({ steps }: { steps: readonly TrailStep[] }) {
  return (
    <ol className={styles.steps}>
      {steps.map(({ Icon, label, at, by, notes = [] }) => (
        <li key={label} className={styles.step}>
          <Icon aria-hidden className={styles.icon} />
          <strong className={styles.label}>{label}</strong>
          <span className={styles.when}>{formatDateTime(at)}</span>
          <span className={styles.who}>{by}</span>
          {notes.map((note) => (
            <span key={note} className={styles.why}>
              {note}
            </span>
          ))}
        </li>
      ))}
    </ol>
  );
}
