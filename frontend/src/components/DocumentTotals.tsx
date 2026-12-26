import { formatAmount } from '../lib/money';
import { Amount } from './Amount';
import styles from './DocumentTotals.module.css';
import { ReadValue } from './ReadValue';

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
      {rows.map((row) => (
        <TotalRow key={row.id} {...row} minorUnit={minorUnit} />
      ))}
      {children}
    </div>
  );
}

/** One amount of a form's bar, labelled by its caption. */
type Figure = Omit<DocumentTotal, 'final'>;

/** The document's Total as a form's bar shows it: large, over a double rule. */
export function TotalFigure(total: Figure & { minorUnit: number }) {
  return (
    <div className={styles.figure}>
      <TotalRow {...total} />
    </div>
  );
}

/**
 * The figures in the bar of a document whose two sides have to come out equal: each side, their
 * difference as large as a Total, and under it whether they balance.
 */
export function BalanceFigures({
  sides,
  difference,
  status,
  minorUnit,
}: {
  sides: readonly Figure[];
  difference: Figure;
  status: React.ReactNode;
  minorUnit: number;
}) {
  return (
    <div className={styles.balance}>
      <div className={styles.sides}>
        {sides.map((side) => (
          <TotalRow key={side.id} {...side} minorUnit={minorUnit} />
        ))}
      </div>
      <div className={styles.difference}>
        <TotalFigure {...difference} minorUnit={minorUnit} />
        {status}
      </div>
    </div>
  );
}

function TotalRow({ id, label, amount, final, minorUnit }: DocumentTotal & { minorUnit: number }) {
  return (
    <div className={styles.row} data-final={final}>
      <span id={id} className={styles.label}>
        {label}
      </span>
      <ReadValue aria-labelledby={id} className={styles.amount}>
        <Amount shown={formatAmount(amount, minorUnit)} />
      </ReadValue>
    </div>
  );
}
