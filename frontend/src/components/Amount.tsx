import { amountParts } from '../lib/money';
import styles from './Amount.module.css';

interface AmountProps {
  /** As formatAmount writes it. */
  shown: string;
  /** Struck through: it no longer counts, such as the Total of a Dibatalkan document. */
  struck?: boolean;
}

/** A formatted amount with its sen faded (Klasik, #263). */
export function Amount({ shown, struck = false }: AmountProps) {
  const { whole, fraction } = amountParts(shown);
  const parts = (
    <>
      {whole}
      {/* Where a narrow column has to turn a long amount: at the sen, never inside the figure. */}
      {fraction !== '' && (
        <>
          <wbr />
          <span className={styles.cents}>{fraction}</span>
        </>
      )}
    </>
  );
  return struck ? <del>{parts}</del> : parts;
}
