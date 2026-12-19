import { Descriptions, Table, type TableColumnsType } from 'antd';
import type { ReactNode } from 'react';

import type { CashMovementCashAccount, CashMovementLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import type { CycleDocument } from './SourceDocumentPage';

const shared = messages.documentForm;

/** What Kas Keluar and Kas Masuk have in common, apart from who the money went to or came from. */
export interface CashMovement extends CycleDocument {
  cash_account: CashMovementCashAccount;
  document_date: string;
  exchange_rate: string;
  reference?: string;
  notes?: string;
  lines: CashMovementLine[];
  net_total: string;
}

/** The labels of the detail page; each document's messages hold them under the same names. */
export interface CashMovementDetailText {
  cashAccountLabel: string;
  dateLabel: string;
  currencyLabel: string;
  currencyValue: (code: string, rate: string) => string;
  referenceLabel: string;
  notesLabel: string;
  accountLabel: string;
  costCenterLabel: string;
  descriptionLabel: string;
  sideLabel: string;
  side: Record<CashMovementLine['side'], string>;
  amountLabel: string;
  netTotalLabel: string;
}

/** The party a movement names: Penerima of a Kas Keluar, Pemberi of a Kas Masuk. */
export interface Counterparty<Movement> {
  label: string;
  of: (movement: Movement) => string | undefined;
}

/** The header fields of a Kas Keluar or Kas Masuk, as Descriptions.Item elements. */
export function cashMovementFields<Movement extends CashMovement>(
  text: CashMovementDetailText,
  counterparty: Counterparty<Movement>,
) {
  return function Fields(movement: Movement): ReactNode {
    const { cash_account: cashAccount } = movement;
    const party = counterparty.of(movement);
    return (
      <>
        <Descriptions.Item label={text.cashAccountLabel}>
          {shared.refLabel(cashAccount.code, cashAccount.name)}
        </Descriptions.Item>
        <Descriptions.Item label={text.dateLabel}>
          {formatDate(movement.document_date)}
        </Descriptions.Item>
        <Descriptions.Item label={text.currencyLabel}>
          {text.currencyValue(movement.currency.code, movement.exchange_rate)}
        </Descriptions.Item>
        {party !== undefined && (
          <Descriptions.Item label={counterparty.label}>{party}</Descriptions.Item>
        )}
        {movement.reference !== undefined && (
          <Descriptions.Item label={text.referenceLabel}>{movement.reference}</Descriptions.Item>
        )}
        {movement.notes !== undefined && (
          <Descriptions.Item label={text.notesLabel}>{movement.notes}</Descriptions.Item>
        )}
      </>
    );
  };
}

interface CashMovementLinesTableProps {
  movement: CashMovement;
  columns: TableColumnsType<CashMovementLine>;
  netTotalLabel: string;
}

/** The lines of a Kas Keluar or Kas Masuk, in the columns its page or voucher gives, with the net total under them. */
export function CashMovementLinesTable({
  movement,
  columns,
  netTotalLabel,
}: CashMovementLinesTableProps) {
  return (
    <Table<CashMovementLine>
      rowKey="line_no"
      columns={columns}
      dataSource={movement.lines}
      pagination={false}
      summary={() => (
        <Table.Summary.Row>
          <Table.Summary.Cell index={0} colSpan={columns.length - 1}>
            {netTotalLabel}
          </Table.Summary.Cell>
          <Table.Summary.Cell index={columns.length - 1} align="right">
            {formatAmount(movement.net_total, movement.currency.minor_unit)}
          </Table.Summary.Cell>
        </Table.Summary.Row>
      )}
    />
  );
}

function lineColumns(
  text: CashMovementDetailText,
  minorUnit: number,
): TableColumnsType<CashMovementLine> {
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

/** The lines of a Kas Keluar or Kas Masuk with the net total under them. */
export function cashMovementBody(text: CashMovementDetailText) {
  return function Body(movement: CashMovement): ReactNode {
    const minorUnit = movement.currency.minor_unit;
    return (
      <CashMovementLinesTable
        movement={movement}
        columns={lineColumns(text, minorUnit)}
        netTotalLabel={text.netTotalLabel}
      />
    );
  };
}
