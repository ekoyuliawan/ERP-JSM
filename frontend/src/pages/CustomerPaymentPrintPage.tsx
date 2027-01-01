import { getRouteApi } from '@tanstack/react-router';
import { Table, theme, type TableColumnsType } from 'antd';

import { PrintedPage } from '../components/PrintedPage';
import {
  PrintedSourceDocument,
  PrintedTotals,
  SignatureRow,
  VoidedStamp,
  VoucherHeading,
} from '../components/PrintedSourceDocument';
import type { CustomerPayment, CustomerPaymentAllocation, Me } from '../lib/api/client';
import {
  customerPaymentAmountColumns,
  customerPaymentAmounts,
} from '../lib/customerPaymentColumns';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, isPositive, sumAmounts } from '../lib/money';
import { runningWords } from '../lib/printRunning';
import { customerPayments } from '../lib/sourceDocuments';
import { terbilangRupiah } from '../lib/terbilang';

const text = messages.customerPaymentPrint;
const route = getRouteApi('/print/sales/customer-payments/$customerPaymentId');
const signers = [text.preparedBy, text.approvedBy, text.receivedBy];

/** The columns naming the invoice, ahead of the amounts; the total row's label spans them. */
const invoiceColumns: TableColumnsType<CustomerPaymentAllocation> = [
  { title: text.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
  {
    title: text.invoiceLabel,
    key: 'invoice',
    // An old invoice number is free text: one with nowhere to break would push Dilunasi off the paper.
    render: (_, { invoice }) => (
      <span style={{ display: 'inline-block', minWidth: '16ch', overflowWrap: 'anywhere' }}>
        {invoice.number}
      </span>
    ),
  },
  {
    title: text.invoiceDateLabel,
    key: 'invoice-date',
    render: (_, { invoice }) => formatDate(invoice.invoice_date),
  },
  {
    title: text.dueDateLabel,
    key: 'due-date',
    render: (_, { invoice }) => formatDate(invoice.due_date),
  },
];

function Proof({ payment, company }: { payment: CustomerPayment; company: Me['company'] }) {
  const { token } = theme.useToken();
  const minorUnit = payment.currency.minor_unit;
  // A deduction is printed only when some line of the receipt carries it.
  const amounts = customerPaymentAmounts(text)
    .map((amount) => ({
      ...amount,
      total: sumAmounts(payment.allocations.map(amount.amountOf)),
    }))
    .filter((amount) => !amount.deduction || isPositive(amount.total));
  const deductions = amounts.filter((amount) => amount.deduction).length;
  const heading = [
    { label: text.numberLabel, value: payment.number ?? payment.draft_code },
    { label: text.dateLabel, value: formatDate(payment.document_date) },
    {
      label: text.customerLabel,
      value: messages.documentForm.refLabel(payment.customer.code, payment.customer.name),
    },
    {
      label: text.cashAccountLabel,
      value: messages.documentForm.refLabel(payment.cash_account.code, payment.cash_account.name),
    },
    ...(payment.reference === undefined
      ? []
      : [{ label: text.referenceLabel, value: payment.reference }]),
    ...(payment.notes === undefined ? [] : [{ label: text.notesLabel, value: payment.notes }]),
  ];
  return (
    // Two deduction columns or more crowd A4 upright; all three run Dilunasi off the paper.
    <PrintedPage
      orientation={deductions > 1 ? 'landscape' : 'portrait'}
      company={company}
      running={runningWords(
        `${text.runningTitle} ${payment.number ?? payment.draft_code}`,
        payment.customer.name,
        payment.status === 'VOIDED' && text.voided,
      )}
    >
      <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>
      {payment.status === 'VOIDED' && <VoidedStamp>{text.voided}</VoidedStamp>}
      <VoucherHeading items={heading} />
      <Table<CustomerPaymentAllocation>
        rowKey="line_no"
        columns={[
          ...invoiceColumns,
          ...customerPaymentAmountColumns(amounts, (amount) => formatAmount(amount, minorUnit)),
        ]}
        dataSource={payment.allocations}
        pagination={false}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0} colSpan={invoiceColumns.length}>
              {text.totalLabel}
            </Table.Summary.Cell>
            {amounts.map(({ key, total }, i) => (
              <Table.Summary.Cell key={key} index={invoiceColumns.length + i} align="right">
                {formatAmount(total, minorUnit)}
              </Table.Summary.Cell>
            ))}
          </Table.Summary.Row>
        )}
      />
      <PrintedTotals
        id="printed-customer-payment-totals"
        title={text.totalsTitle}
        rows={[
          { label: text.cashReceivedLabel, amount: payment.cash_received, due: true },
          ...(isPositive(payment.overpayment)
            ? [{ label: text.overpaymentLabel, amount: payment.overpayment }]
            : []),
        ]}
        minorUnit={minorUnit}
      />
      {payment.currency.code === 'IDR' && (
        <p style={{ margin: `${String(token.marginSM)}px 0 0`, fontStyle: 'italic' }}>
          {text.inWords(terbilangRupiah(payment.cash_received))}
        </p>
      )}
      <SignatureRow
        signers={signers}
        approval={{ role: text.approvedBy, name: payment.trail.approved_by?.name }}
      />
    </PrintedPage>
  );
}

export function CustomerPaymentPrintPage() {
  const { customerPaymentId } = route.useParams();
  return <CustomerPaymentPrint id={customerPaymentId} />;
}

/** The print of one document, on its own or among several. */
export function CustomerPaymentPrint({ id }: { id: string }) {
  return (
    <PrintedSourceDocument document={customerPayments} id={id} text={text}>
      {(payment, company) => <Proof payment={payment} company={company} />}
    </PrintedSourceDocument>
  );
}
