import { HandCoinsIcon } from '@phosphor-icons/react/dist/csr/HandCoins';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { CircleHalfIcon } from '@phosphor-icons/react/dist/csr/CircleHalf';
import { CircleIcon } from '@phosphor-icons/react/dist/csr/Circle';
import { FileMinusIcon } from '@phosphor-icons/react/dist/csr/FileMinus';
import { WalletIcon } from '@phosphor-icons/react/dist/csr/Wallet';
import type { Settlement, SettlementStatus } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, isPositive, sumAmounts, wholePercentOf } from '../lib/money';
import { type Destination, creditNotes, customerPayments } from '../lib/sourceDocuments';
import { RelatedDocuments } from './RelatedDocuments';
import styles from './Settlement.module.css';
import { StatusLabel } from './StatusLabel';

const text = messages.settlement;

const icons = {
  UNPAID: CircleIcon,
  PARTIAL: CircleHalfIcon,
  PAID: CheckCircleIcon,
} satisfies Record<SettlementStatus, unknown>;
// Paid is as done as Diposting; not yet paid stays plain, since most invoices start there.
const tones = {
  UNPAID: undefined,
  PARTIAL: 'info',
  PAID: 'posted',
} as const satisfies Record<SettlementStatus, unknown>;

/** Where a posted invoice stands: an icon and its name. */
export function SettlementStanding({ status }: { status: SettlementStatus }) {
  const tone = tones[status];
  return (
    <StatusLabel Icon={icons[status]} {...(tone !== undefined && { tone })}>
      {text.status[status]}
    </StatusLabel>
  );
}

/**
 * The Penerimaan Pelanggan that settled a posted invoice and the Nota Kredit that cancelled part
 * of it, beside its sheet. A Uang Muka Pelanggan takes no Nota Kredit: `creditable={false}`.
 */
export function SettlementRelated({
  settlement,
  minorUnit,
  creditable = true,
  noPayments = text.noPayments,
}: {
  settlement: Settlement;
  minorUnit: number;
  creditable?: boolean;
  noPayments?: string;
}) {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return (
    <>
      <RelatedDocuments
        title={messages.customerPayments.title}
        Icon={HandCoinsIcon}
        empty={noPayments}
        entries={settlement.payments.map((payment) => ({
          id: payment.customer_payment_id,
          icon: WalletIcon,
          link: customerPayments.routes.detail(payment.customer_payment_id),
          number: payment.number,
          detail: formatDate(payment.document_date),
          value: money(payment.settled),
        }))}
      />
      {creditable && (
        <RelatedDocuments
          title={messages.creditNotes.title}
          Icon={FileMinusIcon}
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
      )}
    </>
  );
}

/**
 * How much of an invoice's or bill's Total its payments have paid, under what is still owed;
 * nothing before the first. What a Nota Kredit cancelled is not paid.
 */
export function PaidShare({
  settlement,
  total,
  minorUnit,
}: {
  settlement: { payments: readonly { settled: string }[] };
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

/** One old invoice or bill of a Saldo Awal, and what settled it. */
export interface OldDocument {
  line_no: number;
  number: string;
  payments: readonly { id: string; number: string; document_date: string; settled: string }[];
}

type OldPayment = OldDocument['payments'][number];

/**
 * The payments that settled the old documents of a posted Saldo Awal, beside its sheet: each payment
 * once, with what it paid of this document and of which old documents.
 */
export function OldDocumentPayments({
  lines,
  title,
  empty,
  link,
  minorUnit,
}: {
  lines: readonly OldDocument[];
  title: string;
  empty: string;
  link: (paymentId: string) => Destination;
  minorUnit: number;
}) {
  const payments = new Map<
    string,
    { payment: OldPayment; settled: { line: OldDocument; amount: string }[] }
  >();
  for (const line of lines) {
    for (const payment of line.payments) {
      const entry = payments.get(payment.id) ?? { payment, settled: [] };
      entry.settled.push({ line, amount: payment.settled });
      payments.set(payment.id, entry);
    }
  }
  // Oldest first; the number settles what one day paid twice.
  const oldestFirst = [...payments.values()].sort((a, b) =>
    `${a.payment.document_date} ${a.payment.number}`.localeCompare(
      `${b.payment.document_date} ${b.payment.number}`,
    ),
  );
  return (
    <RelatedDocuments
      title={title}
      Icon={WalletIcon}
      empty={empty}
      entries={oldestFirst.map(({ payment, settled }) => ({
        id: payment.id,
        icon: WalletIcon,
        link: link(payment.id),
        number: payment.number,
        detail: formatDate(payment.document_date),
        value: formatAmount(sumAmounts(settled.map((share) => share.amount)), minorUnit),
        note:
          settled.length === 1
            ? settled[0]?.line.number
            : settled.map(({ line, amount }) => (
                <div key={line.line_no}>
                  {text.paidOf(line.number, formatAmount(amount, minorUnit))}
                </div>
              )),
      }))}
    />
  );
}
