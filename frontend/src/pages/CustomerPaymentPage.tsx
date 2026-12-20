import { getRouteApi } from '@tanstack/react-router';
import { Descriptions, Flex, Table, theme, type TableColumnsType } from 'antd';

import { PrintLink } from '../components/PrintLink';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CustomerPayment, CustomerPaymentAllocation } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, isPositive } from '../lib/money';
import { customerPayments, isPrintable } from '../lib/sourceDocuments';

const text = messages.customerPayments;
const shared = messages.documentForm;
const route = getRouteApi('/shell/sales/customer-payments/$customerPaymentId');

export function CustomerPaymentPage() {
  const { customerPaymentId } = route.useParams();
  return (
    <SourceDocumentPage
      document={customerPayments}
      id={customerPaymentId}
      fields={paymentFields}
      body={(payment) => <Allocations payment={payment} />}
      links={(payment) =>
        isPrintable(payment) && (
          <PrintLink
            to="/print/sales/customer-payments/$customerPaymentId"
            params={{ customerPaymentId: payment.id }}
          />
        )
      }
    />
  );
}

function paymentFields(payment: CustomerPayment) {
  const minorUnit = payment.currency.minor_unit;
  return (
    <>
      <Descriptions.Item label={text.customerLabel}>
        {shared.refLabel(payment.customer.code, payment.customer.name)}
      </Descriptions.Item>
      <Descriptions.Item label={text.cashAccountLabel}>
        {shared.refLabel(payment.cash_account.code, payment.cash_account.name)}
      </Descriptions.Item>
      <Descriptions.Item label={text.dateLabel}>
        {formatDate(payment.document_date)}
      </Descriptions.Item>
      <Descriptions.Item label={text.cashReceivedLabel}>
        {formatAmount(payment.cash_received, minorUnit)}
      </Descriptions.Item>
      {isPositive(payment.overpayment) && (
        <Descriptions.Item label={text.overpaymentLabel}>
          {formatAmount(payment.overpayment, minorUnit)}
        </Descriptions.Item>
      )}
      {payment.reference !== undefined && (
        <Descriptions.Item label={text.referenceLabel}>{payment.reference}</Descriptions.Item>
      )}
      <Descriptions.Item label={text.currencyLabel}>
        {text.currencyValue(payment.currency.code, payment.exchange_rate)}
      </Descriptions.Item>
      {payment.notes !== undefined && (
        <Descriptions.Item label={text.notesLabel}>{payment.notes}</Descriptions.Item>
      )}
    </>
  );
}

/** The columns of the allocations table on the detail page. */
function allocationColumns(minorUnit: number): TableColumnsType<CustomerPaymentAllocation> {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.invoiceLabel,
      key: 'invoice',
      render: (_, { invoice }) => `${invoice.number} (${text.invoiceKind[invoice.kind]})`,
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
    { title: text.cashLabel, key: 'cash', align: 'right', render: (_, line) => money(line.cash) },
    {
      title: text.discountLabel,
      key: 'discount',
      align: 'right',
      render: (_, line) => money(line.discount),
    },
    {
      title: text.pph23Label,
      key: 'pph23',
      align: 'right',
      render: (_, line) => money(line.pph23_withheld),
    },
    {
      title: text.creditUsedLabel,
      key: 'credit-used',
      align: 'right',
      render: (_, line) => money(line.credit_used),
    },
    {
      title: text.settledLabel,
      key: 'settled',
      align: 'right',
      render: (_, line) => money(line.settled),
    },
  ];
}

function Allocations({ payment }: { payment: CustomerPayment }) {
  const { token } = theme.useToken();
  const minorUnit = payment.currency.minor_unit;
  return (
    <>
      <Table<CustomerPaymentAllocation>
        rowKey="line_no"
        columns={allocationColumns(minorUnit)}
        dataSource={payment.allocations}
        pagination={false}
        scroll={{ x: 'max-content' }}
        style={{ marginBottom: token.marginMD }}
      />
      <Flex vertical align="end">
        <span style={{ whiteSpace: 'nowrap' }}>
          <span id="customer-payment-settled-total">{text.settledTotalLabel}</span>:{' '}
          <output aria-labelledby="customer-payment-settled-total">
            {formatAmount(payment.total_settled, minorUnit)}
          </output>
        </span>
      </Flex>
    </>
  );
}
