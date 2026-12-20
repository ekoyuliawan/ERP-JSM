import { getRouteApi } from '@tanstack/react-router';
import { Table, theme, type TableColumnsType } from 'antd';

import { PrintedPage } from '../components/PrintedPage';
import {
  CompanyLetterhead,
  PrintedSourceDocument,
  SignatureRow,
  VoidedStamp,
  VoucherHeading,
} from '../components/PrintedSourceDocument';
import type { CustomerPayment, CustomerPaymentAllocation, Me } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { customerPayments } from '../lib/sourceDocuments';
import { terbilangRupiah } from '../lib/terbilang';

const text = messages.customerPaymentPrint;
const route = getRouteApi('/print/sales/customer-payments/$customerPaymentId');
const signers = [text.preparedBy, text.approvedBy, text.receivedBy];

function columns(minorUnit: number): TableColumnsType<CustomerPaymentAllocation> {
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
    {
      title: text.settledLabel,
      key: 'settled',
      align: 'right',
      render: (_, line) => formatAmount(line.settled, minorUnit),
    },
  ];
}

function Proof({ payment, company }: { payment: CustomerPayment; company: Me['company'] }) {
  const { token } = theme.useToken();
  const minorUnit = payment.currency.minor_unit;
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
    <PrintedPage orientation="portrait">
      <CompanyLetterhead company={company} />
      <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>
      {payment.status === 'VOIDED' && <VoidedStamp>{text.voided}</VoidedStamp>}
      <VoucherHeading items={heading} />
      <Table<CustomerPaymentAllocation>
        rowKey="line_no"
        columns={columns(minorUnit)}
        dataSource={payment.allocations}
        pagination={false}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0} colSpan={4}>
              {text.cashReceivedLabel}
            </Table.Summary.Cell>
            <Table.Summary.Cell index={1} align="right">
              {formatAmount(payment.cash_received, minorUnit)}
            </Table.Summary.Cell>
          </Table.Summary.Row>
        )}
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
