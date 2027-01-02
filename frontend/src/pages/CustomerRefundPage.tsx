import { getRouteApi } from '@tanstack/react-router';

import { type DocumentReview, noReview } from '../components/DocumentChecks';
import { amountFigure, type DocumentFacts } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { pendingNotes } from '../components/pendingNotes';
import { RelatedDocuments } from '../components/RelatedDocuments';
import { closingFacts, SheetDetails } from '../components/SheetDetails';
import { SheetFoot } from '../components/SheetLines';
import { SheetNotes } from '../components/SheetParty';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CustomerRefund, RefundCreditSource } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import {
  creditNotes,
  customerPayments,
  customerRefunds,
  documentPage,
} from '../lib/sourceDocuments';

const text = messages.customerRefunds;
const shared = messages.documentForm;
const route = getRouteApi('/shell/sales/customer-refunds/$customerRefundId');

/** Where the Kredit of a refund can come from: an overpayment or a Nota Kredit. */
const sourceKinds = {
  CUSTOMER_PAYMENT: customerPayments,
  CREDIT_NOTE: creditNotes,
} satisfies Record<RefundCreditSource['kind'], unknown>;

export function CustomerRefundPage() {
  const { customerRefundId } = route.useParams();
  return (
    <SourceDocumentPage
      document={customerRefunds}
      id={customerRefundId}
      arrangement={{
        party: {
          label: text.customerLabel,
          of: (refund) => shared.refLabel(refund.customer.code, refund.customer.name),
        },
        date: (refund) => refund.document_date,
        facts: refundFacts,
        sheet: (refund) => <RefundSheet refund={refund} />,
        related: (refund) => <CreditSources refund={refund} />,
        useReview: refundReview,
      }}
    />
  );
}

/** What Perlu diperiksa says of a Diajukan refund: others about to pay the same credit back. */
function refundReview(refund: CustomerRefund): DocumentReview {
  if (refund.status !== 'SUBMITTED') {
    return noReview;
  }
  return {
    passed: [],
    notes: pendingNotes(
      [
        {
          key: 'credit',
          name: refund.customer.code,
          outstanding: refund.available_credit,
          settled: refund.amount,
          pending: refund.pending_refunds.map((other) => ({
            ...other,
            settled: other.amount,
            page: documentPage(customerRefunds, other.customer_refund_id),
          })),
        },
      ],
      refund.currency.minor_unit,
      text.claims,
    ),
  };
}

function refundFacts(refund: CustomerRefund): DocumentFacts {
  return [
    { label: text.dateLabel, value: formatDate(refund.document_date) },
    {
      label: text.cashAccountLabel,
      value: shared.refLabel(refund.cash_account.code, refund.cash_account.name),
    },
    refund.reference === undefined
      ? undefined
      : { label: text.referenceLabel, value: refund.reference },
    { ...amountFigure(text.amountLabel, refund.amount, refund), lead: true },
  ];
}

/** The refund as a document: who is paid back, from which account, and how much. */
function RefundSheet({ refund }: { refund: CustomerRefund }) {
  const facts = closingFacts(text, customerRefunds.label, refund);
  return (
    <>
      <SheetFoot
        notes={<SheetNotes label={text.notesLabel} notes={refund.notes} />}
        details={<SheetDetails facts={facts} />}
      >
        <DocumentTotals
          minorUnit={refund.currency.minor_unit}
          rows={[
            {
              id: 'customer-refund-amount',
              label: text.amountLabel,
              amount: refund.amount,
              final: true,
            },
          ]}
        />
      </SheetFoot>
    </>
  );
}

/** The Penerimaan Pelanggan or Nota Kredit whose Kredit a posted refund paid back, oldest first. */
function CreditSources({ refund }: { refund: CustomerRefund }) {
  if (refund.credit_sources.length === 0) {
    return null;
  }
  return (
    <RelatedDocuments
      title={text.creditSourcesTitle}
      help={text.creditSourcesHelp}
      entries={refund.credit_sources.map((source) => ({
        id: source.document_id,
        page: documentPage(sourceKinds[source.kind], source.document_id),
        number: source.number,
        detail: text.creditSourceKind[source.kind],
        value: formatAmount(source.amount, refund.currency.minor_unit),
      }))}
    />
  );
}
