import { Link } from '@tanstack/react-router';
import { Descriptions, Flex, Tag, theme } from 'antd';

import type { Settlement, SettlementStatus } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount } from '../lib/money';
import { type Destination, creditNotes, customerPayments } from '../lib/sourceDocuments';

const text = messages.settlement;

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

/** The Nota Kredit that cancelled part of an invoice, each a link to the note. */
function SettlementCreditNotes({
  settlement,
  minorUnit,
}: {
  settlement: Settlement;
  minorUnit: number;
}) {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return (
    <SettlementList
      empty={text.noCreditNotes}
      entries={settlement.credit_notes.map((note) => ({
        id: note.credit_note_id,
        link: creditNotes.routes.detail(note.credit_note_id),
        number: note.number,
        date: note.document_date,
        value:
          compareAmounts(note.reduction, note.total) === 0
            ? money(note.total)
            : `${money(note.total)}, ${text.reducedInvoice(money(note.reduction))}`,
      }))}
    />
  );
}

/** What a posted Sales Invoice shows of its settlement, under its lines. */
export function SettlementSection({
  settlement,
  minorUnit,
}: {
  settlement: Settlement;
  minorUnit: number;
}) {
  const { token } = theme.useToken();
  return (
    <section aria-labelledby="settlement-title" style={{ marginTop: token.marginLG }}>
      <h2 id="settlement-title" style={{ fontSize: token.fontSizeHeading5 }}>
        {text.title}
      </h2>
      <Descriptions column={1} size="small">
        <Descriptions.Item label={text.outstandingLabel}>
          {formatAmount(settlement.outstanding, minorUnit)}
        </Descriptions.Item>
        <Descriptions.Item label={text.statusLabel}>
          <SettlementTag status={settlement.status} />
        </Descriptions.Item>
        <Descriptions.Item label={text.paymentsTitle}>
          <SettlementPayments settlement={settlement} minorUnit={minorUnit} />
        </Descriptions.Item>
        <Descriptions.Item label={text.creditNotesTitle}>
          <SettlementCreditNotes settlement={settlement} minorUnit={minorUnit} />
        </Descriptions.Item>
      </Descriptions>
    </section>
  );
}
