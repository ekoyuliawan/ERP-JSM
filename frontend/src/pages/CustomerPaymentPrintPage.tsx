import { getRouteApi } from '@tanstack/react-router';
import { Table, theme, type TableColumnsType } from 'antd';

import { PrintedPage } from '../components/PrintedPage';
import {
  CompanyLetterhead,
  PrintedSourceDocument,
  PrintedTotals,
  SignatureRow,
  VoidedStamp,
  VoucherHeading,
} from '../components/PrintedSourceDocument';
import type { CustomerPayment, CustomerPaymentAllocation, Me } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, isPositive, sumAmounts } from '../lib/money';
import { customerPayments } from '../lib/sourceDocuments';
import { terbilangRupiah } from '../lib/terbilang';

const text = messages.customerPaymentPrint;
const route = getRouteApi('/print/sales/customer-payments/$customerPaymentId');
const signers = [text.preparedBy, text.approvedBy, text.receivedBy];

/** An amount each invoice line carries: a column of the printed table, with its total. */
interface AmountColumn {
  key: string;
  label: string;
  amountOf: (line: CustomerPaymentAllocation) => string;
  /** A deduction is printed only when some line of the receipt carries it. */
  hiddenWhenZero?: true;
}

const amountColumns: readonly AmountColumn[] = [
  { key: 'cash', label: text.cashLabel, amountOf: (line) => line.cash },
  {
    key: 'discount',
    label: text.discountLabel,
    amountOf: (line) => line.discount,
    hiddenWhenZero: true,
  },
  {
    key: 'pph23',
    label: text.pph23Label,
    amountOf: (line) => line.pph23_withheld,
    hiddenWhenZero: true,
  },
  {
    key: 'credit-used',
    label: text.creditUsedLabel,
    amountOf: (line) => line.credit_used,
    hiddenWhenZero: true,
  },
  { key: 'settled', label: text.settledLabel, amountOf: (line) => line.settled },
];

function columns(
  amounts: readonly AmountColumn[],
  minorUnit: number,
): TableColumnsType<CustomerPaymentAllocation> {
  return [
    { title: text.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.invoiceLabel,
      key: 'invoice',
      render: (_, { invoice }) => invoice.number,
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
    ...amounts.map(({ key, label, amountOf }) => ({
      title: label,
      key,
      align: 'right' as const,
      render: (_: unknown, line: CustomerPaymentAllocation) =>
        formatAmount(amountOf(line), minorUnit),
    })),
  ];
}

function Proof({ payment, company }: { payment: CustomerPayment; company: Me['company'] }) {
  const { token } = theme.useToken();
  const minorUnit = payment.currency.minor_unit;
  const amounts = amountColumns
    .map((column) => ({
      ...column,
      total: sumAmounts(payment.allocations.map(column.amountOf)),
    }))
    .filter((column) => column.hiddenWhenZero === undefined || isPositive(column.total));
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
    // A deduction column does not fit A4 upright beside Tunai and Dilunasi.
    <PrintedPage
      orientation={amounts.some((column) => column.hiddenWhenZero) ? 'landscape' : 'portrait'}
    >
      <CompanyLetterhead company={company} />
      <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>
      {payment.status === 'VOIDED' && <VoidedStamp>{text.voided}</VoidedStamp>}
      <VoucherHeading items={heading} />
      <Table<CustomerPaymentAllocation>
        rowKey="line_no"
        columns={columns(amounts, minorUnit)}
        dataSource={payment.allocations}
        pagination={false}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0} colSpan={4}>
              {text.totalLabel}
            </Table.Summary.Cell>
            {amounts.map(({ key, total }, i) => (
              <Table.Summary.Cell key={key} index={i + 4} align="right">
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
          { label: text.cashReceivedLabel, amount: payment.cash_received },
          ...(isPositive(payment.overpayment)
            ? [{ label: text.overpaymentLabel, amount: payment.overpayment }]
            : []),
        ]}
        minorUnit={minorUnit}
      />
      {payment.currency.code === 'IDR' && (
        <p style={{ marginTop: token.marginMD, fontStyle: 'italic' }}>
          {text.inWords(terbilangRupiah(payment.cash_received))}
        </p>
      )}
      <SignatureRow signers={signers} />
    </PrintedPage>
  );
}

export function CustomerPaymentPrintPage() {
  const { customerPaymentId } = route.useParams();
  return (
    <PrintedSourceDocument document={customerPayments} id={customerPaymentId} text={text}>
      {(payment, company) => <Proof payment={payment} company={company} />}
    </PrintedSourceDocument>
  );
}
