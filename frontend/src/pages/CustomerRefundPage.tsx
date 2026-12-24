import { FileMinusIcon } from '@phosphor-icons/react/dist/csr/FileMinus';
import { WalletIcon } from '@phosphor-icons/react/dist/csr/Wallet';
import { getRouteApi } from '@tanstack/react-router';

import { Amount } from '../components/Amount';
import type { KeyFigures } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { RelatedDocuments } from '../components/RelatedDocuments';
import { SheetHead } from '../components/SheetHead';
import { SheetFoot } from '../components/SheetLines';
import { SheetNotes, SheetParty } from '../components/SheetParty';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CustomerRefund, RefundCreditSource } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { creditNotes, customerPayments, customerRefunds } from '../lib/sourceDocuments';

const text = messages.customerRefunds;
const shared = messages.documentForm;
const route = getRouteApi('/shell/sales/customer-refunds/$customerRefundId');

/** Where the Kredit of a refund can come from: an overpayment or a Nota Kredit. */
const sourceKinds = {
  CUSTOMER_PAYMENT: { icon: WalletIcon, routes: customerPayments.routes },
  CREDIT_NOTE: { icon: FileMinusIcon, routes: creditNotes.routes },
} satisfies Record<RefundCreditSource['kind'], unknown>;

export function CustomerRefundPage() {
  const { customerRefundId } = route.useParams();
  return (
    <SourceDocumentPage
      document={customerRefunds}
      id={customerRefundId}
      arrangement={{
        party: (refund) => shared.refLabel(refund.customer.code, refund.customer.name),
        figures: refundFigures,
        sheet: (refund) => <RefundSheet refund={refund} />,
        related: (refund) => <CreditSources refund={refund} />,
        useActions: useRefundActions,
      }}
    />
  );
}

function useRefundActions(): DocumentActions {
  return { more: [] };
}

function refundFigures(refund: CustomerRefund): KeyFigures {
  return [
    {
      label: text.amountLabel,
      lead: true,
      value: (
        <Amount
          shown={formatAmount(refund.amount, refund.currency.minor_unit)}
          struck={refund.status === 'VOIDED'}
        />
      ),
    },
  ];
}

/** The refund as a document: who is paid back, from which account, and how much. */
function RefundSheet({ refund }: { refund: CustomerRefund }) {
  const facts = [
    { label: text.dateLabel, value: formatDate(refund.document_date) },
    {
      label: text.cashAccountLabel,
      value: shared.refLabel(refund.cash_account.code, refund.cash_account.name),
    },
    { label: text.referenceLabel, value: refund.reference },
    {
      label: text.currencyLabel,
      value: text.currencyValue(refund.currency.code, refund.exchange_rate),
    },
    // Before Posting the title carries the Kode itself.
    {
      label: messages.sourceDocument(customerRefunds.label).codeLabel,
      value: refund.number === undefined ? undefined : refund.draft_code,
    },
  ];
  return (
    <>
      <SheetHead
        facts={facts}
        party={<SheetParty label={text.customerLabel} name={refund.customer.name} />}
      />
      <SheetFoot>
        <SheetNotes label={text.notesLabel} notes={refund.notes} />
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
        icon: sourceKinds[source.kind].icon,
        link: sourceKinds[source.kind].routes.detail(source.document_id),
        number: source.number,
        detail: text.creditSourceKind[source.kind],
        value: formatAmount(source.amount, refund.currency.minor_unit),
      }))}
    />
  );
}
