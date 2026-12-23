import { getRouteApi } from '@tanstack/react-router';
import { Descriptions, Table, Typography, theme, type TableColumnsType } from 'antd';

import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CustomerRefund, RefundCreditSource } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { customerRefunds } from '../lib/sourceDocuments';

const text = messages.customerRefunds;
const { refLabel } = messages.documentForm;
const route = getRouteApi('/shell/sales/customer-refunds/$customerRefundId');

function refundFields(refund: CustomerRefund) {
  return (
    <>
      <Descriptions.Item label={text.customerLabel}>
        {refLabel(refund.customer.code, refund.customer.name)}
      </Descriptions.Item>
      <Descriptions.Item label={text.cashAccountLabel}>
        {refLabel(refund.cash_account.code, refund.cash_account.name)}
      </Descriptions.Item>
      <Descriptions.Item label={text.dateLabel}>
        {formatDate(refund.document_date)}
      </Descriptions.Item>
      <Descriptions.Item label={text.amountLabel}>
        {formatAmount(refund.amount, refund.currency.minor_unit)}
      </Descriptions.Item>
      {refund.reference !== undefined && (
        <Descriptions.Item label={text.referenceLabel}>{refund.reference}</Descriptions.Item>
      )}
      <Descriptions.Item label={text.currencyLabel}>
        {text.currencyValue(refund.currency.code, refund.exchange_rate)}
      </Descriptions.Item>
      {refund.notes !== undefined && (
        <Descriptions.Item label={text.notesLabel}>{refund.notes}</Descriptions.Item>
      )}
    </>
  );
}

function sourceColumns(minorUnit: number): TableColumnsType<RefundCreditSource> {
  return [
    { title: text.creditSourceNumber, dataIndex: 'number', key: 'number' },
    {
      title: text.creditKindColumn,
      key: 'kind',
      render: (_, { kind }) => text.creditSourceKind[kind],
    },
    {
      title: text.creditSourceAmount,
      key: 'amount',
      align: 'right',
      render: (_, { amount }) => formatAmount(amount, minorUnit),
    },
  ];
}

/** The Penerimaan Pelanggan or Nota Kredit whose Kredit a posted refund paid back, oldest first. */
function CreditSources({ refund }: { refund: CustomerRefund }) {
  const { token } = theme.useToken();
  if (refund.credit_sources.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="customer-refund-sources-title">
      <Typography.Title
        level={2}
        id="customer-refund-sources-title"
        style={{ fontSize: token.fontSizeHeading5 }}
      >
        {text.creditSourcesTitle}
      </Typography.Title>
      <Typography.Paragraph type="secondary">{text.creditSourcesHelp}</Typography.Paragraph>
      <Table<RefundCreditSource>
        rowKey="document_id"
        columns={sourceColumns(refund.currency.minor_unit)}
        dataSource={refund.credit_sources}
        pagination={false}
        scroll={{ x: 'max-content' }}
        size="small"
      />
    </section>
  );
}

export function CustomerRefundPage() {
  const { customerRefundId } = route.useParams();
  return (
    <SourceDocumentPage
      document={customerRefunds}
      id={customerRefundId}
      fields={refundFields}
      body={(refund) => <CreditSources refund={refund} />}
    />
  );
}
