import { formatAmount } from '../lib/money';
import { Amount } from './Amount';
import styles from './DocumentTotals.module.css';

export interface DocumentTotal {
  /** Element id the amount is labelled by, so a test or a reader finds it by its label. */
  id: string;
  label: string;
  amount: string;
  /** The document's total, over a double rule. What follows from it below is not one. */
  final?: boolean;
}

/**
 * The totals under a document's lines, on its detail and its form alike: each amount labelled by
 * its caption.
 */
export function DocumentTotals({
  rows,
  minorUnit,
  children,
}: {
  rows: readonly DocumentTotal[];
  minorUnit: number;
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.totals}>
      {rows.map(({ id, label, amount, final }) => (
        <div key={id} className={styles.row} data-final={final}>
          <span id={id} className={styles.label}>
            {label}
          </span>
          <output aria-labelledby={id} className={styles.amount}>
            <Amount shown={formatAmount(amount, minorUnit)} />
          </output>
        </div>
      ))}
      {children}
    </div>
  );
}
