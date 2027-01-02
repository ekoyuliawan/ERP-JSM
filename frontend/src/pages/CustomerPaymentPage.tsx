import { getRouteApi } from '@tanstack/react-router';
import type { TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import { type DocumentReview, noReview } from '../components/DocumentChecks';
import { amountFigure, type DocumentFacts } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { pendingNotes } from '../components/pendingNotes';
import { PrintLink } from '../components/PrintLink';
import { ReceiptRow } from '../components/ReceiptRow';
import { closingFacts, SheetDetails } from '../components/SheetDetails';
import { LineName, LineNumber, LineText, SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetNotes } from '../components/SheetParty';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CustomerPayment, CustomerPaymentAllocation } from '../lib/api/client';
import {
  customerPaymentAmountColumns,
  customerPaymentAmounts,
} from '../lib/customerPaymentColumns';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { hasPaymentReceipt } from '../lib/officialReceipt';
import { formatAmount, isPositive } from '../lib/money';
import {
  customerDeposits,
  customerPayments,
  isPrintable,
  salesInvoices,
  documentPage,
} from '../lib/sourceDocuments';
import { DocumentNumber } from '../components/DocumentNumber';

const text = messages.customerPayments;
const shared = messages.documentForm;
const route = getRouteApi('/shell/sales/customer-payments/$customerPaymentId');

export function CustomerPaymentPage() {
  const { customerPaymentId } = route.useParams();
  return (
    <SourceDocumentPage
      document={customerPayments}
      id={customerPaymentId}
      arrangement={{
        party: {
          label: text.customerLabel,
          of: (payment) => shared.refLabel(payment.customer.code, payment.customer.name),
        },
        date: (payment) => payment.document_date,
        facts: paymentFacts,
        // What it settles is more than the cash with a discount, PPh 23, or Kredit used.
        totals: (payment) =>
          [
            { label: text.cashReceivedLabel, amount: payment.cash_received },
            { label: text.settledTotalLabel, amount: payment.total_settled },
            // It becomes Kredit Pelanggan at Posting.
            ...(isPositive(payment.overpayment)
              ? [{ label: text.overpaymentLabel, amount: payment.overpayment }]
              : []),
          ].map(({ label, amount }) => ({
            label,
            value: <Amount shown={formatAmount(amount, payment.currency.minor_unit)} />,
          })),
        sheet: (payment) => <PaymentSheet payment={payment} />,
        related: (payment) =>
          hasPaymentReceipt(payment) &&
          isPrintable(payment) && (
            <ReceiptRow
              to="/print/sales/customer-payments/$customerPaymentId/receipt"
              params={{ customerPaymentId: payment.id }}
            />
          ),
        useActions: usePaymentActions,
        useReview: paymentReview,
      }}
    />
  );
}

/** What Perlu diperiksa says of a Diajukan receipt: an invoice another one is about to settle too. */
function paymentReview(payment: CustomerPayment): DocumentReview {
  if (payment.status !== 'SUBMITTED') {
    return noReview;
  }
  return {
    passed: [],
    notes: pendingNotes(
      payment.allocations.map(({ invoice, outstanding, settled, pending_payments }) => ({
        key: invoice.id,
        name: invoice.number,
        outstanding,
        settled,
        pending: pending_payments.map((other) => ({
          ...other,
          page: documentPage(customerPayments, other.customer_payment_id),
        })),
      })),
      payment.currency.minor_unit,
      text.claims,
    ),
  };
}

function usePaymentActions(payment: CustomerPayment): DocumentActions {
  return {
    more: [],
    buttons: isPrintable(payment) && (
      <PrintLink
        to="/print/sales/customer-payments/$customerPaymentId"
        params={{ customerPaymentId: payment.id }}
      />
    ),
  };
}

/** When and by what reference it came in, what came in, what it settled, and any excess. */
function paymentFacts(payment: CustomerPayment): DocumentFacts {
  const minorUnit = payment.currency.minor_unit;
  const money = (label: string, amount: string) => ({
    label,
    money: true,
    value: <Amount shown={formatAmount(amount, minorUnit)} />,
  });
  return [
    { label: text.dateLabel, value: formatDate(payment.document_date) },
    payment.reference === undefined
      ? undefined
      : { label: text.referenceLabel, value: payment.reference },
    {
      ...amountFigure(text.cashReceivedLabel, payment.cash_received, payment),
      lead: true,
    },
    money(text.settledTotalLabel, payment.total_settled),
    isPositive(payment.overpayment) ? money(text.overpaymentLabel, payment.overpayment) : undefined,
  ];
}

/** The receipt as a document: who paid, into which account, and each invoice it settles. */
function PaymentSheet({ payment }: { payment: CustomerPayment }) {
  const minorUnit = payment.currency.minor_unit;
  const facts = [
    {
      label: text.cashAccountLabel,
      value: shared.refLabel(payment.cash_account.code, payment.cash_account.name),
    },
    ...closingFacts(text, customerPayments.label, payment),
  ];
  return (
    <>
      <SheetLines<CustomerPaymentAllocation>
        rowKey="line_no"
        columns={allocationColumns(minorUnit)}
        dataSource={payment.allocations}
      />
      <SheetFoot
        notes={<SheetNotes label={text.notesLabel} notes={payment.notes} />}
        details={<SheetDetails facts={facts} />}
      >
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            {
              id: 'customer-payment-settled-total',
              label: text.settledTotalLabel,
              amount: payment.total_settled,
              final: true,
            },
          ]}
        />
      </SheetFoot>
    </>
  );
}

const billDocuments = { SALES_INVOICE: salesInvoices, CUSTOMER_DEPOSIT: customerDeposits };

/** Which invoice a line settles: its number, a link where it has a page the User may open, and its dates. */
function SettledInvoice({ invoice }: { invoice: CustomerPaymentAllocation['invoice'] }) {
  return (
    <LineName>
      {/* The number is never cut. */}
      <LineNumber>
        {invoice.kind === 'OPENING_RECEIVABLE' ? (
          invoice.number
        ) : (
          <DocumentNumber page={documentPage(billDocuments[invoice.kind], invoice.id)}>
            {invoice.number}
          </DocumentNumber>
        )}
      </LineNumber>
      {/* The day the invoice is of comes with the rest on hover, on focus, and on paper. */}
      <LineText
        row="second"
        text={`${text.dueDateLabel} ${formatDate(invoice.due_date)} · ${text.invoiceKind[invoice.kind]}`}
        also={[`${text.invoiceDateLabel}: ${formatDate(invoice.invoice_date)}`]}
      >
        <span>{text.dueDateLabel}</span> <span>{formatDate(invoice.due_date)}</span>
        {' · '}
        <span>{text.invoiceKind[invoice.kind]}</span>
      </LineText>
    </LineName>
  );
}

function allocationColumns(minorUnit: number): TableColumnsType<CustomerPaymentAllocation> {
  const amounts = customerPaymentAmountColumns(customerPaymentAmounts(text), (amount) => (
    <Amount shown={formatAmount(amount, minorUnit)} />
  ));
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.invoiceLabel,
      key: 'invoice',
      render: (_, { invoice }) => <SettledInvoice invoice={invoice} />,
    },
    // Dilunasi stays in sight when the columns of deductions scroll.
    ...amounts.map((column) =>
      column.key === 'settled' ? { ...column, fixed: 'end' as const } : column,
    ),
  ];
}
