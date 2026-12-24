import { Typography } from 'antd';
import type { ReactNode } from 'react';

import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { Amount } from './Amount';
import styles from './FormBar.module.css';

const text = messages.documentForm;

interface FormBarProps {
  /** How many mistakes the save just refused still has; 0 for none. */
  errorCount: number;
  total: ReactNode;
  /** The form's buttons. */
  children: ReactNode;
}

/** The bar at the foot of a document's form: its Total and the ways to save it, always in sight. */
export function FormBar({ errorCount, total, children }: FormBarProps) {
  return (
    <div role="group" aria-label={text.barLabel} className={styles.bar}>
      <Typography.Text type="danger" role="alert">
        {errorCount > 0 ? text.errorCount(errorCount) : null}
      </Typography.Text>
      <div className={styles.end}>
        {total}
        <div className={styles.actions}>{children}</div>
      </div>
    </div>
  );
}

interface TotalFigureProps {
  /** Element id the amount is labelled by. */
  id: string;
  label: string;
  amount: string;
  minorUnit: number;
}

/** The document's Total as the bar shows it: large, over a double rule. */
export function TotalFigure({ id, label, amount, minorUnit }: TotalFigureProps) {
  return (
    <div className={styles.total}>
      <span id={id} className={styles.label}>
        {label}
      </span>
      <output aria-labelledby={id} className={styles.figure}>
        <Amount shown={formatAmount(amount, minorUnit)} />
      </output>
    </div>
  );
}
