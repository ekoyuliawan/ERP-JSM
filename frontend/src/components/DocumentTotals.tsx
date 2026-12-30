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

/**
 * The figures of a document as the bar of its form shows them, each under its caption: `before`
 * are what it is worked out from, ahead of the document's Total, which is larger.
 */
export function TotalFigure({
  before = [],
  minorUnit,
  ...total
}: Figure & { before?: readonly Figure[]; minorUnit: number }) {
  return (
    <div className={styles.figures}>
      {before.map((figure) => (
        <TotalRow key={figure.id} {...figure} minorUnit={minorUnit} />
      ))}
      <div className={styles.lead}>
        <TotalRow {...total} minorUnit={minorUnit} />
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
        <span className={styles.digits}>
          <Amount shown={formatAmount(amount, minorUnit)} />
        </span>
      </ReadValue>
    </div>
  );
}
