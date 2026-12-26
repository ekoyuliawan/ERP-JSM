import { Typography } from 'antd';
import type { ReactNode } from 'react';

import { useSettled } from '../hooks/useSettled';
import { messages } from '../lib/messages';
import styles from './FormBar.module.css';

const text = messages.documentForm;

interface FormBarProps {
  /** How many mistakes the save just refused still has; 0 for none. */
  errorCount: number;
  /** How many saves were asked for: each one that is refused says its count at once. */
  submitCount: number;
  total: ReactNode;
  /** The keys that save, at the start of the bar. */
  hints: ReactNode;
  children: ReactNode;
}

/** The bar at the foot of a document's form: its Total and the ways to save it, always in sight. */
export function FormBar({ errorCount, submitCount, total, hints, children }: FormBarProps) {
  // While the User puts the fields right, a lower count waits for the typing to stop.
  const counted = useSettled(errorCount > 0 ? errorCount : null, {
    firstAtOnce: true,
    atOnceOnChangeOf: submitCount,
  });
  return (
    <div role="group" aria-label={text.barLabel} className={styles.bar}>
      <div className={styles.start}>
        {hints}
        <Typography.Text type="danger" role="alert">
          {counted === null ? null : text.errorCount(counted)}
        </Typography.Text>
      </div>
      <div className={styles.end}>
        {total}
        <div className={styles.actions}>{children}</div>
      </div>
    </div>
  );
}
