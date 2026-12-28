import { CalendarCheckIcon } from '@phosphor-icons/react/dist/csr/CalendarCheck';
import { Typography } from 'antd';

import type { PaymentTermRef } from '../lib/api/client';
import { formatQuantity } from '../lib/money';
import styles from './PaymentTermPanel.module.css';
import { SideSection } from './SideSection';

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
  return (
    <SideSection title={text.termTitle} Icon={CalendarCheckIcon}>
      {term === undefined ? (
        <Typography.Text type="secondary">{missing}</Typography.Text>
      ) : (
        <Term term={term} text={text} note={note} />
      )}
    </SideSection>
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
