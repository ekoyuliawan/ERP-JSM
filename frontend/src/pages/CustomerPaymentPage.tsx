import { Link, getRouteApi } from '@tanstack/react-router';
import { Typography, type TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import type { KeyFigures } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { PrintLink } from '../components/PrintLink';
import { closingFacts, SheetHead } from '../components/SheetHead';
import { LineName, LineNote, SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetNotes, SheetParty } from '../components/SheetParty';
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
} from '../lib/sourceDocuments';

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
        figures: paymentFigures,
        // What it settles is more than the cash with a discount, PPh 23, or Kredit used.
        totals: (payment) =>
          [
            { label: text.cashReceivedLabel, amount: payment.cash_received },
            { label: text.settledTotalLabel, amount: payment.total_settled },
          ].map(({ label, amount }) => ({
            label,
            value: <Amount shown={formatAmount(amount, payment.currency.minor_unit)} />,
          })),
        sheet: (payment) => <PaymentSheet payment={payment} />,
        useActions: usePaymentActions,
      }}
    />
  );
}

function usePaymentActions(payment: CustomerPayment): DocumentActions {
  return {
    more: [],
    buttons: isPrintable(payment) && (
      <>
        <PrintLink
          to="/print/sales/customer-payments/$customerPaymentId"
          params={{ customerPaymentId: payment.id }}
        />
        {hasPaymentReceipt(payment) && (
          <PrintLink
            to="/print/sales/customer-payments/$customerPaymentId/receipt"
            params={{ customerPaymentId: payment.id }}
          >
            {messages.officialReceipt.print}
          </PrintLink>
        )}
      </>
    ),
  };
}

/** What came in, what it settled, and what of it became Kredit Pelanggan. */
function paymentFigures(payment: CustomerPayment): KeyFigures {
  const minorUnit = payment.currency.minor_unit;
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return [
    {
      label: text.cashReceivedLabel,
      lead: true,
      value: <Amount shown={money(payment.cash_received)} struck={payment.status === 'VOIDED'} />,
    },
    { label: text.settledTotalLabel, value: <Amount shown={money(payment.total_settled)} /> },
    isPositive(payment.overpayment)
      ? { label: text.overpaymentLabel, value: <Amount shown={money(payment.overpayment)} /> }
      : undefined,
  ];
}

/** The receipt as a document: who paid, into which account, and each invoice it settles. */
function PaymentSheet({ payment }: { payment: CustomerPayment }) {
  const minorUnit = payment.currency.minor_unit;
  const facts = [
    { label: text.dateLabel, value: formatDate(payment.document_date) },
    {
      label: text.cashAccountLabel,
      value: shared.refLabel(payment.cash_account.code, payment.cash_account.name),
    },
    { label: text.referenceLabel, value: payment.reference },
    ...closingFacts(text, customerPayments.label, payment),
  ];
  return (
    <>
      <SheetHead
        facts={facts}
        party={<SheetParty label={text.customerLabel} name={payment.customer.name} />}
      />
      <SheetLines<CustomerPaymentAllocation>
        rowKey="line_no"
        columns={allocationColumns(minorUnit)}
        dataSource={payment.allocations}
      />
      <SheetFoot>
        <SheetNotes label={text.notesLabel} notes={payment.notes} />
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

/** Which invoice a line settles: its number, a link where it has a page of its own, and its dates. */
function SettledInvoice({ invoice }: { invoice: CustomerPaymentAllocation['invoice'] }) {
  return (
    <LineName>
      <Typography.Text strong>
        {invoice.kind === 'OPENING_RECEIVABLE' ? (
          invoice.number
        ) : (
          <Link {...billDocuments[invoice.kind].routes.detail(invoice.id)}>{invoice.number}</Link>
        )}
      </Typography.Text>
      <div>{text.invoiceKind[invoice.kind]}</div>
      <LineNote figure>
        <span>{text.invoiceDateLabel}:</span> <span>{formatDate(invoice.invoice_date)}</span>
      </LineNote>
      <LineNote figure>
        <span>{text.dueDateLabel}:</span> <span>{formatDate(invoice.due_date)}</span>
      </LineNote>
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
