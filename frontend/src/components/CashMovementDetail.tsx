import { Table, type TableColumnsType, Typography } from 'antd';

import type { CashMovementCashAccount, CashMovementLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { Amount } from './Amount';
import type { KeyFigures } from './DocumentSheet';
import { DocumentTotals } from './DocumentTotals';
import { closingFacts, SheetHead } from './SheetHead';
import { LineCode, LineCostCenter, LineName, SheetFoot, SheetLines } from './SheetLines';
import { SheetNotes, SheetParty } from './SheetParty';
import type { Arrangement, CycleDocument } from './SourceDocumentPage';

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

/** How a Kas Keluar or Kas Masuk is arranged on its detail page (DocumentSheet). */
export function cashMovementArrangement<Movement extends CashMovement>(
  text: CashMovementDetailText,
  documentLabel: string,
  counterparty: Counterparty<Movement>,
): Arrangement<Movement> {
  return {
    party: counterparty.of,
    figures: (movement): KeyFigures => [
      {
        label: text.netTotalLabel,
        lead: true,
        value: (
          <Amount
            shown={formatAmount(movement.net_total, movement.currency.minor_unit)}
            struck={movement.status === 'VOIDED'}
          />
        ),
      },
    ],
    sheet: (movement) => (
      <MovementSheet
        movement={movement}
        text={text}
        documentLabel={documentLabel}
        party={{ label: counterparty.label, name: counterparty.of(movement) }}
      />
    ),
  };
}

/** The movement as a document: its account and party, each line, and the net total. */
function MovementSheet({
  movement,
  text,
  documentLabel,
  party,
}: {
  movement: CashMovement;
  text: CashMovementDetailText;
  documentLabel: string;
  party: { label: string; name: string | undefined };
}) {
  const { cash_account: cashAccount } = movement;
  const minorUnit = movement.currency.minor_unit;
  const facts = [
    { label: text.dateLabel, value: formatDate(movement.document_date) },
    { label: text.cashAccountLabel, value: shared.refLabel(cashAccount.code, cashAccount.name) },
    { label: text.referenceLabel, value: movement.reference },
    ...closingFacts(text, documentLabel, movement),
  ];
  return (
    <>
      <SheetHead
        facts={facts}
        party={
          party.name === undefined ? undefined : (
            <SheetParty label={party.label} name={party.name} />
          )
        }
      />
      <SheetLines<CashMovementLine>
        rowKey="line_no"
        columns={lineColumns(text, minorUnit)}
        dataSource={movement.lines}
      />
      <SheetFoot>
        <SheetNotes label={text.notesLabel} notes={movement.notes} />
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            {
              id: 'cash-movement-net-total',
              label: text.netTotalLabel,
              amount: movement.net_total,
              final: true,
            },
          ]}
        />
      </SheetFoot>
    </>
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
      render: (_, { account, description }) => (
        <LineName>
          <Typography.Text strong>{shared.refLabel(account.code, account.name)}</Typography.Text>
          {description !== undefined && <div>{description}</div>}
        </LineName>
      ),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) => <LineCostCenter costCenter={cost_center} />,
    },
    {
      title: text.sideLabel,
      key: 'side',
      render: (_, { side }) => <LineCode>{text.side[side]}</LineCode>,
    },
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      fixed: 'end',
      render: (_, { amount }) => <Amount shown={formatAmount(amount, minorUnit)} />,
    },
  ];
}

interface CashMovementLinesTableProps {
  movement: CashMovement;
  columns: TableColumnsType<CashMovementLine>;
  netTotalLabel: string;
}

/** The lines of a printed Kas Keluar or Kas Masuk, in the columns its voucher gives, with the net total under them. */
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
