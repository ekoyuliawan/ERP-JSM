import { getRouteApi } from '@tanstack/react-router';
import { Descriptions, Table, type TableColumnsType } from 'antd';

import { PrintLink } from '../components/PrintLink';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CashDisbursement, CashDisbursementLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { cashDisbursements, isPrintable } from '../lib/sourceDocuments';

const text = messages.cashDisbursements;
const shared = messages.documentForm;
const route = getRouteApi('/shell/cash-bank/disbursements/$cashDisbursementId');

export function CashDisbursementPage() {
  const { cashDisbursementId } = route.useParams();
  return (
    <SourceDocumentPage
      document={cashDisbursements}
      id={cashDisbursementId}
      fields={disbursementFields}
      body={disbursementLines}
      links={(disbursement) =>
        isPrintable(disbursement) && (
          <PrintLink
            to="/print/cash-bank/disbursements/$cashDisbursementId"
            params={{ cashDisbursementId: disbursement.id }}
          />
        )
      }
    />
  );
}

function disbursementFields(disbursement: CashDisbursement) {
  const { cash_account: cashAccount } = disbursement;
  return (
    <>
      <Descriptions.Item label={text.cashAccountLabel}>
        {shared.refLabel(cashAccount.code, cashAccount.name)}
      </Descriptions.Item>
      <Descriptions.Item label={text.dateLabel}>
        {formatDate(disbursement.document_date)}
      </Descriptions.Item>
      <Descriptions.Item label={text.currencyLabel}>
        {text.currencyValue(disbursement.currency.code, disbursement.exchange_rate)}
      </Descriptions.Item>
      {disbursement.payee !== undefined && (
        <Descriptions.Item label={text.payeeLabel}>{disbursement.payee}</Descriptions.Item>
      )}
      {disbursement.reference !== undefined && (
        <Descriptions.Item label={text.referenceLabel}>{disbursement.reference}</Descriptions.Item>
      )}
      {disbursement.notes !== undefined && (
        <Descriptions.Item label={text.notesLabel}>{disbursement.notes}</Descriptions.Item>
      )}
    </>
  );
}

function lineColumns(minorUnit: number): TableColumnsType<CashDisbursementLine> {
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.accountLabel,
      key: 'account',
      render: (_, { account }) => shared.refLabel(account.code, account.name),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) =>
        cost_center === undefined ? '' : shared.refLabel(cost_center.code, cost_center.name),
    },
    { title: text.descriptionLabel, dataIndex: 'description', key: 'description' },
    { title: text.sideLabel, key: 'side', render: (_, { side }) => text.side[side] },
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      render: (_, { amount }) => formatAmount(amount, minorUnit),
    },
  ];
}

function disbursementLines(disbursement: CashDisbursement) {
  const minorUnit = disbursement.currency.minor_unit;
  return (
    <Table<CashDisbursementLine>
      rowKey="line_no"
      columns={lineColumns(minorUnit)}
      dataSource={disbursement.lines}
      pagination={false}
      summary={() => (
        <Table.Summary.Row>
          <Table.Summary.Cell index={0} colSpan={5}>
            {text.netTotalLabel}
          </Table.Summary.Cell>
          <Table.Summary.Cell index={5} align="right">
            {formatAmount(disbursement.net_total, minorUnit)}
          </Table.Summary.Cell>
        </Table.Summary.Row>
      )}
    />
  );
}
