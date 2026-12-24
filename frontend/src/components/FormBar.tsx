import { Typography } from 'antd';
import type { ReactNode } from 'react';

import { messages } from '../lib/messages';
import styles from './FormBar.module.css';

const text = messages.documentForm;

interface FormBarProps {
  /** How many mistakes the save just refused still has; 0 for none. */
  errorCount: number;
  total: ReactNode;
  /** The keys that save, at the start of the bar. */
  hints: ReactNode;
  children: ReactNode;
}

/** The bar at the foot of a document's form: its Total and the ways to save it, always in sight. */
export function FormBar({ errorCount, total, hints, children }: FormBarProps) {
  return (
    <div role="group" aria-label={text.barLabel} className={styles.bar}>
      <div className={styles.start}>
        {hints}
        <Typography.Text type="danger" role="alert">
          {errorCount > 0 ? text.errorCount(errorCount) : null}
        </Typography.Text>
      </div>
      <div className={styles.end}>
        {total}
        <div className={styles.actions}>{children}</div>
      </div>
    </div>
  );
}
