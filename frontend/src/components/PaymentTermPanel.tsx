import { Typography } from 'antd';
import { useId } from 'react';

import type { PaymentTermRef } from '../lib/api/client';
import { formatQuantity } from '../lib/money';
import styles from './PaymentTermPanel.module.css';

interface PaymentTermPanelText {
  termTitle: string;
  termDue: (days: number) => string;
  termDiscount: (percent: string, days: number) => string;
}

/**
 * The Termin pembayaran of who a form's document is with, and what else is said about them, beside
 * the form. `missing` says why there is no Termin: nobody chosen, or one no longer offered.
 */
export function PaymentTermPanel({
  term,
  text,
  missing,
  note,
}: {
  term: PaymentTermRef | undefined;
  text: PaymentTermPanelText;
  missing: string;
  /** Such as the address a Pelanggan is billed at. */
  note?: string | undefined;
}) {
  const id = useId();
  // Not a SideSection: the form already draws the card this stands in.
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className={styles.title}>
        {text.termTitle}
      </h2>
      {term === undefined ? (
        <Typography.Text type="secondary">{missing}</Typography.Text>
      ) : (
        <Term term={term} text={text} note={note} />
      )}
    </section>
  );
}

function Term({
  term,
  text,
  note,
}: {
  term: PaymentTermRef;
  text: PaymentTermPanelText;
  note: string | undefined;
}) {
  const { discount_percent: percent, discount_days: days } = term;
  return (
    <>
      <div className={styles.name}>{term.name}</div>
      <div className={styles.terms}>
        <div>{text.termDue(term.net_days)}</div>
        {percent !== undefined && days !== undefined && (
          <div>{text.termDiscount(formatQuantity(percent), days)}</div>
        )}
      </div>
      {note !== undefined && <div className={styles.address}>{note}</div>}
    </>
  );
}
