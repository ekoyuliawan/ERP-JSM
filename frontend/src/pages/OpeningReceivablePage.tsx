import { getRouteApi } from '@tanstack/react-router';
import { Descriptions, Flex, Table, theme, type TableColumnsType } from 'antd';

import { SettlementPayments, SettlementTag } from '../components/Settlement';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { OpeningReceivable, OpeningReceivableLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { openingReceivables } from '../lib/sourceDocuments';

const text = messages.openingReceivables;
const shared = messages.documentForm;
const settlementText = messages.settlement;
const route = getRouteApi('/shell/sales/opening-receivables/$openingReceivableId');

export function OpeningReceivablePage() {
  const { openingReceivableId } = route.useParams();
  return (
    <SourceDocumentPage
      document={openingReceivables}
      id={openingReceivableId}
      fields={documentFields}
      body={(document) => <Lines document={document} />}
    />
  );
}

function documentFields(document: OpeningReceivable) {
  return (
    <>
      <Descriptions.Item label={text.dateLabel}>
        {formatDate(document.document_date)}
      </Descriptions.Item>
      <Descriptions.Item label={text.currencyLabel}>
        {text.currencyValue(document.currency.code, document.exchange_rate)}
      </Descriptions.Item>
      {document.notes !== undefined && (
        <Descriptions.Item label={text.notesLabel}>{document.notes}</Descriptions.Item>
      )}
    </>
  );
}

/** What each old invoice still owes, and the receipts that settled it, once the document posted. */
function settlementColumns(
  minorUnit: number,
  lines: readonly OpeningReceivableLine[],
): TableColumnsType<OpeningReceivableLine> {
  if (!lines.some((line) => line.settlement !== undefined)) {
    return [];
  }
  return [
    {
      title: settlementText.outstandingLabel,
      key: 'settlement-outstanding',
      align: 'right',
      render: (_, { settlement }) =>
        settlement === undefined ? '' : formatAmount(settlement.outstanding, minorUnit),
    },
    {
      title: settlementText.statusLabel,
      key: 'settlement-status',
      render: (_, { settlement }) =>
        settlement === undefined ? '' : <SettlementTag status={settlement.status} />,
    },
    {
      title: settlementText.paymentsTitle,
      key: 'settlement-payments',
      render: (_, { settlement }) =>
        settlement === undefined ? (
          ''
        ) : (
          <SettlementPayments settlement={settlement} minorUnit={minorUnit} />
        ),
    },
  ];
}

function lineColumns(
  minorUnit: number,
  lines: readonly OpeningReceivableLine[],
): TableColumnsType<OpeningReceivableLine> {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.customerLabel,
      key: 'customer',
      render: (_, { customer }) => shared.refLabel(customer.code, customer.name),
    },
    { title: text.invoiceNumberLabel, dataIndex: 'invoice_number', key: 'invoice-number' },
    {
      title: text.invoiceDateLabel,
      key: 'invoice-date',
      render: (_, line) => formatDate(line.invoice_date),
    },
    {
      title: text.dueDateLabel,
      key: 'due-date',
      render: (_, line) => formatDate(line.due_date),
    },
    {
      title: text.outstandingLabel,
      key: 'outstanding',
      align: 'right',
      render: (_, line) => money(line.outstanding_amount),
    },
    {
      title: text.pph23Label,
      key: 'pph23',
      align: 'right',
      render: (_, line) => money(line.estimated_pph23),
    },
    ...settlementColumns(minorUnit, lines),
  ];
}

function Lines({ document }: { document: OpeningReceivable }) {
  const { token } = theme.useToken();
  const minorUnit = document.currency.minor_unit;
  return (
    <>
      <Table<OpeningReceivableLine>
        rowKey="line_no"
        columns={lineColumns(minorUnit, document.lines)}
        dataSource={document.lines}
        pagination={false}
        scroll={{ x: 'max-content' }}
        style={{ marginBottom: token.marginMD }}
      />
      <Flex vertical align="end">
        <span style={{ whiteSpace: 'nowrap' }}>
          <span id="opening-receivable-total">{text.totalLabel}</span>:{' '}
          <output aria-labelledby="opening-receivable-total">
            {formatAmount(document.total, minorUnit)}
          </output>
        </span>
      </Flex>
    </>
  );
}
