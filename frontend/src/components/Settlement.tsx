import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { CircleHalfIcon } from '@phosphor-icons/react/dist/csr/CircleHalf';
import { CircleIcon } from '@phosphor-icons/react/dist/csr/Circle';
import type { Settlement, SettlementStatus } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { documentStanding } from '../lib/documentStatus';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, isPositive, sumAmounts, wholePercentOf } from '../lib/money';
import {
  creditNotes,
  customerPayments,
  documentPage,
  type SourceDocumentAdapter,
} from '../lib/sourceDocuments';
import { type RelatedDocument, RelatedDocuments } from './RelatedDocuments';
import styles from './Settlement.module.css';
import { StatusLabel } from './StatusLabel';

const text = messages.settlement;

const looks = {
  UNPAID: { Icon: CircleIcon },
  PARTIAL: { Icon: CircleHalfIcon, tone: 'info', solid: true },
  PAID: { Icon: CheckCircleIcon, tone: 'posted', solid: true },
} as const satisfies Record<SettlementStatus, object>;

/** Where a posted invoice stands: an icon and its name, without a background. */
export function SettlementStanding({ status }: { status: SettlementStatus }) {
  return <StatusLabel {...looks[status]}>{text.status[status]}</StatusLabel>;
}

/** A Diajukan payment that names an invoice or bill: it settles nothing until posted. */
interface Waiting {
  id: string;
  draft_code: string;
  approved: boolean;
  settled: string;
}

/** How one is listed under the posted ones, which `document` opens. */
function waitingEntry(
  { id, draft_code, approved, settled }: Waiting,
  document: SourceDocumentAdapter<unknown>,
  minorUnit: number,
): RelatedDocument {
  const { name } = documentStanding({
    status: 'SUBMITTED',
    approval: approved ? 'APPROVED' : undefined,
  });
  return {
    id,
    page: documentPage(document, id),
    number: draft_code,
    detail: text.waiting(name),
    value: formatAmount(settled, minorUnit),
  };
}

/** The Diajukan payments of a posted invoice or bill, as its list takes them. */
export function waitingEntries(
  waiting: readonly Waiting[],
  document: SourceDocumentAdapter<unknown>,
  minorUnit: number,
) {
  return waiting.map((each) => waitingEntry(each, document, minorUnit));
}

/** The Penerimaan Pelanggan that settled a posted invoice, beside its sheet, with what is paid of it. */
export function SettlementPayments({
  settlement,
  total,
  minorUnit,
  noPayments = text.noPayments,
  foot,
}: {
  settlement: Settlement;
  total: string;
  minorUnit: number;
  noPayments?: string;
  /** Under the payments, e.g. an estimate the invoice carries. */
  foot?: React.ReactNode;
}) {
  const share = <PaidShare settlement={settlement} total={total} minorUnit={minorUnit} />;
  return (
    <RelatedDocuments
      title={messages.customerPayments.title}
      empty={noPayments}
      entries={settlement.payments.map((payment) => ({
        id: payment.customer_payment_id,
        page: documentPage(customerPayments, payment.customer_payment_id),
        number: payment.number,
        detail: formatDate(payment.document_date),
        value: formatAmount(payment.settled, minorUnit),
      }))}
      waiting={waitingEntries(
        settlement.pending_payments.map((pending) => ({
          ...pending,
          id: pending.customer_payment_id,
        })),
        customerPayments,
        minorUnit,
      )}
      foot={
        isPositive(sumAmounts(settlement.payments.map((payment) => payment.settled))) || foot ? (
          <>
            {share}
            {foot}
          </>
        ) : undefined
      }
    />
  );
}

/** The Nota Kredit that cancelled part of a posted invoice, among its related documents. */
export function SettlementCreditNotes({
  settlement,
  minorUnit,
}: {
  settlement: Settlement;
  minorUnit: number;
}) {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return (
    <RelatedDocuments
      title={messages.creditNotes.title}
      empty={text.noCreditNotes}
      entries={settlement.credit_notes.map((note) => ({
        id: note.credit_note_id,
        page: documentPage(creditNotes, note.credit_note_id),
        number: note.number,
        detail: formatDate(note.document_date),
        value: money(note.total),
        ...(compareAmounts(note.reduction, note.total) !== 0 && {
          note: text.reducedInvoice(money(note.reduction)),
        }),
      }))}
    />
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

/** One old invoice or bill of a Saldo Awal, what settled it, and what is Diajukan for it. */
export interface OldDocument {
  line_no: number;
  number: string;
  payments: readonly { id: string; number: string; document_date: string; settled: string }[];
  waiting: readonly Waiting[];
}

/** Each payment once, with what it takes of which old documents. */
function byPayment<Payment extends { id: string; settled: string }>(
  lines: readonly OldDocument[],
  of: (line: OldDocument) => readonly Payment[],
) {
  const payments = new Map<
    string,
    { payment: Payment; settled: { line: OldDocument; amount: string }[] }
  >();
  for (const line of lines) {
    for (const payment of of(line)) {
      const entry = payments.get(payment.id) ?? { payment, settled: [] };
      entry.settled.push({ line, amount: payment.settled });
      payments.set(payment.id, entry);
    }
  }
  return [...payments.values()];
}

/** What one payment takes of this Saldo Awal, and of which of its old documents. */
function sharesOf(settled: readonly { line: OldDocument; amount: string }[], minorUnit: number) {
  return {
    total: sumAmounts(settled.map((share) => share.amount)),
    note:
      settled.length === 1
        ? settled[0]?.line.number
        : settled.map(({ line, amount }) => (
            <div key={line.line_no}>
              {text.paidOf(line.number, formatAmount(amount, minorUnit))}
            </div>
          )),
  };
}

/**
 * The payments that settled the old documents of a posted Saldo Awal, beside its sheet: each payment
 * once, with what it paid of this document and of which old documents; under them the Diajukan ones.
 */
export function OldDocumentPayments({
  lines,
  title,
  empty,
  document,
  minorUnit,
}: {
  lines: readonly OldDocument[];
  title: string;
  empty: string;
  document: SourceDocumentAdapter<unknown>;
  minorUnit: number;
}) {
  // Oldest first; the number settles what one day paid twice.
  const oldestFirst = byPayment(lines, (line) => line.payments).sort((a, b) =>
    `${a.payment.document_date} ${a.payment.number}`.localeCompare(
      `${b.payment.document_date} ${b.payment.number}`,
    ),
  );
  const waiting = byPayment(lines, (line) => line.waiting).sort((a, b) =>
    a.payment.draft_code.localeCompare(b.payment.draft_code),
  );
  return (
    <RelatedDocuments
      title={title}
      empty={empty}
      entries={oldestFirst.map(({ payment, settled }) => {
        const { total, note } = sharesOf(settled, minorUnit);
        return {
          id: payment.id,
          page: documentPage(document, payment.id),
          number: payment.number,
          detail: formatDate(payment.document_date),
          value: formatAmount(total, minorUnit),
          note,
        };
      })}
      waiting={waiting.map(({ payment, settled }) => {
        const { total, note } = sharesOf(settled, minorUnit);
        return { ...waitingEntry({ ...payment, settled: total }, document, minorUnit), note };
      })}
    />
  );
}
