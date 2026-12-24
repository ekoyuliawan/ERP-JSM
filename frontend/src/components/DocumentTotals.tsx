import { formatAmount } from '../lib/money';
import { Amount } from './Amount';
import styles from './DocumentTotals.module.css';

export interface DocumentTotal {
  /** Element id the amount is labelled by, so a test or a reader finds it by its label. */
  id: string;
  label: string;
  amount: string;
}

/**
 * The totals under a document's lines, on its detail and its form alike: each amount labelled by
 * its caption, the last one the final total over a double rule.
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
      {rows.map(({ id, label, amount }, index) => (
        <div key={id} className={index === rows.length - 1 ? styles.final : styles.row}>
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
