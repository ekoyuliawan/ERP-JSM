import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { CircleHalfIcon } from '@phosphor-icons/react/dist/csr/CircleHalf';
import { CircleIcon } from '@phosphor-icons/react/dist/csr/Circle';
import { FileMinusIcon } from '@phosphor-icons/react/dist/csr/FileMinus';
import { WalletIcon } from '@phosphor-icons/react/dist/csr/Wallet';
import { Link } from '@tanstack/react-router';
import { Flex, Tag, theme } from 'antd';

import type { Settlement, SettlementStatus } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, isPositive, sumAmounts, wholePercentOf } from '../lib/money';
import { type Destination, creditNotes, customerPayments } from '../lib/sourceDocuments';
import { Amount } from './Amount';
import statusStyles from './DocumentStatusLabel.module.css';
import styles from './Settlement.module.css';
import { SideSection } from './SideSection';

const text = messages.settlement;

const icons = {
  UNPAID: CircleIcon,
  PARTIAL: CircleHalfIcon,
  PAID: CheckCircleIcon,
} satisfies Record<SettlementStatus, unknown>;

const colors: Record<SettlementStatus, string> = {
  UNPAID: 'default',
  PARTIAL: 'processing',
  PAID: 'success',
};

/** Where a posted invoice stands: Belum lunas, Lunas sebagian or Lunas. */
export function SettlementTag({ status }: { status: SettlementStatus }) {
  return <Tag color={colors[status]}>{text.status[status]}</Tag>;
}

interface SettlementEntry {
  id: string;
  link: Destination;
  number: string;
  date: string;
  value: string;
}

/** The documents that took something off an invoice, one row each, or `empty` when there are none. */
function SettlementList({ entries, empty }: { entries: SettlementEntry[]; empty: string }) {
  const { token } = theme.useToken();
  if (entries.length === 0) {
    return <span>{empty}</span>;
  }
  return (
    <Flex vertical gap={token.marginXXS}>
      {entries.map((entry) => (
        <span key={entry.id}>
          <Link {...entry.link}>{entry.number}</Link>
          {', '}
          {formatDate(entry.date)}
          {': '}
          {entry.value}
        </span>
      ))}
    </Flex>
  );
}

/** The Penerimaan Pelanggan that settled an invoice, each a link to the receipt. */
export function SettlementPayments({
  settlement,
  minorUnit,
}: {
  settlement: Settlement;
  minorUnit: number;
}) {
  return (
    <SettlementList
      empty={text.noPayments}
      entries={settlement.payments.map((payment) => ({
        id: payment.customer_payment_id,
        link: customerPayments.routes.detail(payment.customer_payment_id),
        number: payment.number,
        date: payment.document_date,
        value: formatAmount(payment.settled, minorUnit),
      }))}
    />
  );
}

/** Where a posted invoice stands, beside its title in the frame: an icon and its name. */
export function SettlementStanding({ status }: { status: SettlementStatus }) {
  const Icon = icons[status];
  return (
    <span className={statusStyles.status}>
      <Icon aria-hidden className={statusStyles.icon} />
      {text.status[status]}
    </span>
  );
}

/** One document that took something off an invoice, in the column beside its sheet. */
function RelatedEntry({
  icon: Icon,
  link,
  number,
  date,
  value,
  note,
}: SettlementEntry & { icon: typeof WalletIcon; note?: string }) {
  return (
    <li className={styles.entry}>
      <Icon aria-hidden className={styles.icon} />
      <Link {...link} className={styles.number}>
        {number}
      </Link>
      <span className={styles.date}>{formatDate(date)}</span>
      <span className={styles.amount}>
        <Amount shown={value} />
      </span>
      {note !== undefined && <span className={styles.note}>{note}</span>}
    </li>
  );
}

/**
 * The Penerimaan Pelanggan that settled a posted invoice and the Nota Kredit that cancelled part
 * of it, beside its sheet.
 */
export function SettlementRelated({
  settlement,
  minorUnit,
}: {
  settlement: Settlement;
  minorUnit: number;
}) {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return (
    <>
      <SideSection title={messages.customerPayments.title}>
        {settlement.payments.length === 0 ? (
          <span className={styles.secondary}>{text.noPayments}</span>
        ) : (
          <ul className={styles.entries}>
            {settlement.payments.map((payment) => (
              <RelatedEntry
                key={payment.customer_payment_id}
                id={payment.customer_payment_id}
                icon={WalletIcon}
                link={customerPayments.routes.detail(payment.customer_payment_id)}
                number={payment.number}
                date={payment.document_date}
                value={money(payment.settled)}
              />
            ))}
          </ul>
        )}
      </SideSection>
      <SideSection title={messages.creditNotes.title}>
        {settlement.credit_notes.length === 0 ? (
          <span className={styles.secondary}>{text.noCreditNotes}</span>
        ) : (
          <ul className={styles.entries}>
            {settlement.credit_notes.map((note) => (
              <RelatedEntry
                key={note.credit_note_id}
                id={note.credit_note_id}
                icon={FileMinusIcon}
                link={creditNotes.routes.detail(note.credit_note_id)}
                number={note.number}
                date={note.document_date}
                value={money(note.total)}
                {...(compareAmounts(note.reduction, note.total) !== 0 && {
                  note: text.reducedInvoice(money(note.reduction)),
                })}
              />
            ))}
          </ul>
        )}
      </SideSection>
    </>
  );
}

/**
 * How much of an invoice's Total its Penerimaan Pelanggan have paid, under what it still owes;
 * nothing before the first. What a Nota Kredit cancelled is not paid.
 */
export function PaidShare({
  settlement,
  total,
  minorUnit,
}: {
  settlement: Settlement;
  total: string;
  minorUnit: number;
}) {
  const paid = sumAmounts(settlement.payments.map((payment) => payment.settled));
  if (!isPositive(paid)) {
    return null;
  }
  const percent = wholePercentOf(paid, total);
  const whole = formatAmount(total, minorUnit);
  return (
    <span className={styles.share}>
      <span aria-hidden className={styles.meter}>
        <span className={styles.paid} style={{ width: `${String(percent)}%` }} />
      </span>
      {percent === 0
        ? messages.salesInvoices.paidShareUnderOne(whole)
        : messages.salesInvoices.paidShare(String(percent), whole)}
    </span>
  );
}
