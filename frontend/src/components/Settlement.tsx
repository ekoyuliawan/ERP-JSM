import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { CircleHalfIcon } from '@phosphor-icons/react/dist/csr/CircleHalf';
import { CircleIcon } from '@phosphor-icons/react/dist/csr/Circle';
import { FileMinusIcon } from '@phosphor-icons/react/dist/csr/FileMinus';
import { WalletIcon } from '@phosphor-icons/react/dist/csr/Wallet';
import type { OpeningReceivableLine, Settlement, SettlementStatus } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, isPositive, sumAmounts, wholePercentOf } from '../lib/money';
import { creditNotes, customerPayments } from '../lib/sourceDocuments';
import statusStyles from './DocumentStatusLabel.module.css';
import { RelatedDocuments } from './RelatedDocuments';
import styles from './Settlement.module.css';

const text = messages.settlement;

const icons = {
  UNPAID: CircleIcon,
  PARTIAL: CircleHalfIcon,
  PAID: CheckCircleIcon,
} satisfies Record<SettlementStatus, unknown>;

/** Where a posted invoice stands: an icon and its name, without a background (Klasik). */
export function SettlementStanding({ status }: { status: SettlementStatus }) {
  const Icon = icons[status];
  return (
    <span className={statusStyles.status}>
      <Icon aria-hidden className={statusStyles.icon} />
      {text.status[status]}
    </span>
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
      <RelatedDocuments
        title={messages.customerPayments.title}
        empty={text.noPayments}
        entries={settlement.payments.map((payment) => ({
          id: payment.customer_payment_id,
          icon: WalletIcon,
          link: customerPayments.routes.detail(payment.customer_payment_id),
          number: payment.number,
          detail: formatDate(payment.document_date),
          value: money(payment.settled),
        }))}
      />
      <RelatedDocuments
        title={messages.creditNotes.title}
        empty={text.noCreditNotes}
        entries={settlement.credit_notes.map((note) => ({
          id: note.credit_note_id,
          icon: FileMinusIcon,
          link: creditNotes.routes.detail(note.credit_note_id),
          number: note.number,
          detail: formatDate(note.document_date),
          value: money(note.total),
          ...(compareAmounts(note.reduction, note.total) !== 0 && {
            note: text.reducedInvoice(money(note.reduction)),
          }),
        }))}
      />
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

/** What one receipt paid of one old invoice. */
interface OldInvoiceShare {
  line: OpeningReceivableLine;
  amount: string;
}

/**
 * The Penerimaan Pelanggan that settled the old invoices of a posted Saldo Awal Piutang, beside its
 * sheet: each receipt once, with what it paid of this document and of which invoices.
 */
export function OldInvoiceReceipts({
  lines,
  minorUnit,
}: {
  lines: readonly OpeningReceivableLine[];
  minorUnit: number;
}) {
  const receipts = new Map<
    string,
    { payment: Settlement['payments'][number]; settled: OldInvoiceShare[] }
  >();
  for (const line of lines) {
    for (const payment of line.settlement?.payments ?? []) {
      const receipt = receipts.get(payment.customer_payment_id) ?? { payment, settled: [] };
      receipt.settled.push({ line, amount: payment.settled });
      receipts.set(payment.customer_payment_id, receipt);
    }
  }
  // Oldest first; the number settles what one day received twice.
  const oldestFirst = [...receipts.values()].sort((a, b) =>
    `${a.payment.document_date} ${a.payment.number}`.localeCompare(
      `${b.payment.document_date} ${b.payment.number}`,
    ),
  );
  return (
    <RelatedDocuments
      title={messages.customerPayments.title}
      empty={text.noOldInvoicePayments}
      entries={oldestFirst.map(({ payment, settled }) => ({
        id: payment.customer_payment_id,
        icon: WalletIcon,
        link: customerPayments.routes.detail(payment.customer_payment_id),
        number: payment.number,
        detail: formatDate(payment.document_date),
        value: formatAmount(sumAmounts(settled.map((share) => share.amount)), minorUnit),
        note:
          settled.length === 1
            ? settled[0]?.line.invoice_number
            : settled.map(({ line, amount }) => (
                <div key={line.line_no}>
                  {text.paidOf(line.invoice_number, formatAmount(amount, minorUnit))}
                </div>
              )),
      }))}
    />
  );
}
