import { Link } from '@tanstack/react-router';
import { Descriptions, Flex, Tag, theme } from 'antd';

import type { Settlement, SettlementStatus } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount } from '../lib/money';
import { creditNotes, customerPayments } from '../lib/sourceDocuments';

const text = messages.settlement;

const colors: Record<SettlementStatus, string> = {
  UNPAID: 'default',
  PARTIAL: 'warning',
  PAID: 'success',
};

/** Where a posted invoice stands: Belum lunas, Lunas sebagian or Lunas. */
export function SettlementTag({ status }: { status: SettlementStatus }) {
  return <Tag color={colors[status]}>{text.status[status]}</Tag>;
}

/** The Penerimaan Pelanggan that settled an invoice, each a link to the receipt. */
export function SettlementPayments({
  settlement,
  minorUnit,
}: {
  settlement: Settlement;
  minorUnit: number;
}) {
  const { token } = theme.useToken();
  if (settlement.payments.length === 0) {
    return <span>{text.noPayments}</span>;
  }
  return (
    <Flex vertical gap={token.marginXXS}>
      {settlement.payments.map((payment) => (
        <span key={payment.customer_payment_id}>
          <Link {...customerPayments.routes.detail(payment.customer_payment_id)}>
            {payment.number}
          </Link>
          {', '}
          {formatDate(payment.document_date)}
          {': '}
          {formatAmount(payment.settled, minorUnit)}
        </span>
      ))}
    </Flex>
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
  const { token } = theme.useToken();
  if (settlement.credit_notes.length === 0) {
    return <span>{text.noCreditNotes}</span>;
  }
  return (
    <Flex vertical gap={token.marginXXS}>
      {settlement.credit_notes.map((note) => (
        <span key={note.credit_note_id}>
          <Link {...creditNotes.routes.detail(note.credit_note_id)}>{note.number}</Link>
          {', '}
          {formatDate(note.document_date)}
          {': '}
          {formatAmount(note.total, minorUnit)}
          {compareAmounts(note.reduction, note.total) !== 0 &&
            `, ${text.reducedInvoice(formatAmount(note.reduction, minorUnit))}`}
        </span>
      ))}
    </Flex>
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
