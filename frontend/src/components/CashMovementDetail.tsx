import type { TableColumnsType } from 'antd';
import type { ReactNode } from 'react';

import type { CashMovementCashAccount, CashMovementLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { uncentredResultLines } from '../lib/lineChecks';
import { messages } from '../lib/messages';
import { shownAmount } from '../lib/money';
import { isPrintable } from '../lib/sourceDocuments';
import { Amount } from './Amount';
import { amountFigure, type DocumentFacts } from './DocumentSheet';
import { DocumentTotals } from './DocumentTotals';
import { closingFacts, SheetDetails } from './SheetDetails';
import {
  LineAccount,
  LineCode,
  LineCostCenter,
  LineNote,
  SheetFoot,
  SheetLines,
} from './SheetLines';
import { SheetNotes } from './SheetParty';
import type { Arrangement, CycleDocument, Party } from './SourceDocumentPage';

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
  /** Whether a Draf could not be submitted as it stands. */
  provisional: boolean;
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
  sideLabel: string;
  side: Record<CashMovementLine['side'], string>;
  amountLabel: string;
  netTotalLabel: string;
  provisionalNetTotalLabel: string;
}

/** The party a movement names: Penerima of a Kas Keluar, Pemberi of a Kas Masuk. */
export type Counterparty<Movement> = Party<Movement>;

/** The label of the Total bersih, which says "sementara" while a line is left out of it. */
function netTotalLabel(movement: CashMovement, text: CashMovementDetailText): string {
  const leavesOut =
    movement.provisional &&
    (movement.lines.length === 0 || movement.lines.some((line) => line.incomplete));
  return leavesOut ? text.provisionalNetTotalLabel : text.netTotalLabel;
}

/** How a Kas Keluar or Kas Masuk is arranged on its detail page (DocumentSheet). */
export function cashMovementArrangement<Movement extends CashMovement>(
  text: CashMovementDetailText,
  documentLabel: string,
  counterparty: Counterparty<Movement>,
  /** The link to its Bukti Kas, offered once it can be printed. */
  printLink: (movement: Movement) => ReactNode,
): Arrangement<Movement> {
  return {
    party: counterparty,
    date: (movement) => movement.document_date,
    lineChecks: (movement) => ({
      uncentred: uncentredResultLines(movement.lines),
    }),
    facts: (movement): DocumentFacts => [
      { label: text.dateLabel, value: formatDate(movement.document_date) },
      {
        label: text.cashAccountLabel,
        value: shared.refLabel(movement.cash_account.code, movement.cash_account.name),
      },
      movement.reference === undefined
        ? undefined
        : { label: text.referenceLabel, value: movement.reference },
      { ...amountFigure(netTotalLabel(movement, text), movement.net_total, movement), lead: true },
    ],
    incomplete: (movement) => movement.provisional,
    sheet: (movement) => (
      <MovementSheet movement={movement} text={text} documentLabel={documentLabel} />
    ),
    useActions: (movement) => ({
      more: [],
      buttons: isPrintable(movement) && printLink(movement),
    }),
  };
}

/** The movement as a document: each line and the net total, its account and party in the strip. */
function MovementSheet({
  movement,
  text,
  documentLabel,
}: {
  movement: CashMovement;
  text: CashMovementDetailText;
  documentLabel: string;
}) {
  const minorUnit = movement.currency.minor_unit;
  return (
    <>
      <SheetLines<CashMovementLine>
        rowKey="line_no"
        columns={lineColumns(text, minorUnit)}
        dataSource={movement.lines}
      />
      <SheetFoot
        notes={<SheetNotes label={text.notesLabel} notes={movement.notes} />}
        details={<SheetDetails facts={closingFacts(text, documentLabel, movement)} />}
      >
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            {
              id: 'cash-movement-net-total',
              label: netTotalLabel(movement, text),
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
      render: (_, { account, description, incomplete }) => (
        <>
          <LineAccount account={account} note={description} />
          {incomplete && <LineNote>{shared.incompleteLabel}</LineNote>}
        </>
      ),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) => <LineCostCenter costCenter={cost_center} roomy />,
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
      render: (_, { amount }) => <Amount shown={shownAmount(amount, minorUnit)} />,
    },
  ];
}
