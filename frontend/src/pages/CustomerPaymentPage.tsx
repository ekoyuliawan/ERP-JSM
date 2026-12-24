import { Link, getRouteApi } from '@tanstack/react-router';
import { Typography, type TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import type { KeyFigures } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { PrintLink } from '../components/PrintLink';
import { SheetHead } from '../components/SheetHead';
import { LineName, LineNote, SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetNotes, SheetParty } from '../components/SheetParty';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CustomerPayment, CustomerPaymentAllocation } from '../lib/api/client';
import { customerPaymentAmounts } from '../lib/customerPaymentColumns';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, isPositive } from '../lib/money';
import { customerPayments, isPrintable, salesInvoices } from '../lib/sourceDocuments';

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
        party: (payment) => shared.refLabel(payment.customer.code, payment.customer.name),
        figures: paymentFigures,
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
      <PrintLink
        to="/print/sales/customer-payments/$customerPaymentId"
        params={{ customerPaymentId: payment.id }}
      />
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
    {
      label: text.currencyLabel,
      value: text.currencyValue(payment.currency.code, payment.exchange_rate),
    },
    // Before Posting the title carries the Kode itself.
    {
      label: messages.sourceDocument(customerPayments.label).codeLabel,
      value: payment.number === undefined ? undefined : payment.draft_code,
    },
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

/** Which invoice a line settles: its number, a link where it has a page of its own, and its dates. */
function SettledInvoice({ invoice }: { invoice: CustomerPaymentAllocation['invoice'] }) {
  return (
    <LineName>
      <Typography.Text strong>
        {invoice.kind === 'SALES_INVOICE' ? (
          <Link {...salesInvoices.routes.detail(invoice.id)}>{invoice.number}</Link>
        ) : (
          invoice.number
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
  const amounts = customerPaymentAmounts(text);
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.invoiceLabel,
      key: 'invoice',
      render: (_, { invoice }) => <SettledInvoice invoice={invoice} />,
    },
    ...amounts.map(({ key, label, amountOf }) => ({
      title: label,
      key,
      align: 'right' as const,
      // Dilunasi stays in sight when the columns of deductions scroll.
      ...(key === 'settled' && { fixed: 'end' as const }),
      render: (_: unknown, line: CustomerPaymentAllocation) => (
        <Amount shown={formatAmount(amountOf(line), minorUnit)} />
      ),
    })),
  ];
}
