import { Typography, type TableColumnsType } from 'antd';

import type { Currency, DocumentStatus, SettlementStatus } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, sumAmounts } from '../lib/money';
import { Amount } from './Amount';
import type { KeyFigure, KeyFigures } from './DocumentSheet';
import { DocumentTotals } from './DocumentTotals';
import { SettlementStanding } from './Settlement';
import { SheetHead, type SheetFact } from './SheetHead';
import { LineName, LineNote, SheetFoot, SheetLines } from './SheetLines';
import { SheetNotes } from './SheetParty';

const shared = messages.documentForm;

/** What the two Saldo Awal documents share on their detail page. */
interface OpeningDocument<Line> {
  status: DocumentStatus;
  currency: Currency;
  total: string;
  notes?: string;
  lines: Line[];
}

interface OpeningLine {
  line_no: number;
  due_date: string;
  outstanding_amount: string;
  /** Once posted: what the old document still owes. */
  settlement?: { outstanding: string; status: SettlementStatus };
}

/** Its old documents have a sisa and payments of their own once the document is posted. */
export function isSettling(document: OpeningDocument<OpeningLine>): boolean {
  return document.lines.some((line) => line.settlement !== undefined);
}

/** Its Total and how many old documents it brings in; once posted, what they still owe first. */
export function openingFigures(
  document: OpeningDocument<OpeningLine>,
  text: { totalLabel: string; lineCountLabel: string },
  currentLabel: string,
): KeyFigures {
  const money = (amount: string) => formatAmount(amount, document.currency.minor_unit);
  const count: KeyFigure = { label: text.lineCountLabel, value: String(document.lines.length) };
  const total = <Amount shown={money(document.total)} struck={document.status === 'VOIDED'} />;
  if (!isSettling(document)) {
    return [{ label: text.totalLabel, lead: true, value: total }, count];
  }
  const outstanding = sumAmounts(
    document.lines.flatMap(({ settlement }) =>
      settlement === undefined ? [] : [settlement.outstanding],
    ),
  );
  return [
    { label: currentLabel, lead: true, value: <Amount shown={money(outstanding)} /> },
    { label: text.totalLabel, value: total },
    count,
  ];
}

interface OpeningSheetProps<Line> {
  document: OpeningDocument<Line>;
  facts: readonly SheetFact[];
  text: {
    totalLabel: string;
    notesLabel: string;
    dueDateLabel: string;
    outstandingLabel: string;
  };
  /** What a posted line still owes, beside what it was entered with. */
  currentLabel: string;
  totalId: string;
  party: { title: string; of: (line: Line) => { code: string; name: string } };
  old: {
    numberTitle: string;
    dateTitle: string;
    number: (line: Line) => string;
    date: (line: Line) => string;
  };
  /** Columns of the document's own, after the amount. */
  more?: TableColumnsType<Line>;
}

/** A Saldo Awal as a document: its facts, each old document still owed, and their total. */
export function OpeningSheet<Line extends OpeningLine>(props: OpeningSheetProps<Line>) {
  const { document, facts, text, totalId } = props;
  const minorUnit = document.currency.minor_unit;
  return (
    <>
      <SheetHead facts={facts} />
      <SheetLines<Line>
        rowKey="line_no"
        columns={openingColumns(props)}
        dataSource={document.lines}
      />
      <SheetFoot>
        <SheetNotes label={text.notesLabel} notes={document.notes} />
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[{ id: totalId, label: text.totalLabel, amount: document.total, final: true }]}
        />
      </SheetFoot>
    </>
  );
}

/** A posted document adds what each old one still owes, with where it stands under it. */
function openingColumns<Line extends OpeningLine>({
  document,
  text,
  currentLabel,
  party,
  old,
  more = [],
}: OpeningSheetProps<Line>): TableColumnsType<Line> {
  const money = (amount: string) => (
    <Amount shown={formatAmount(amount, document.currency.minor_unit)} />
  );
  // One column for both: a column each would push the status out of sight at 1200px.
  const settlementColumns: TableColumnsType<Line> = isSettling(document)
    ? [
        {
          title: currentLabel,
          key: 'settlement',
          align: 'right',
          render: (_, { settlement }) =>
            settlement === undefined ? (
              ''
            ) : (
              <>
                <div>{money(settlement.outstanding)}</div>
                <LineNote figure>
                  <SettlementStanding status={settlement.status} />
                </LineNote>
              </>
            ),
        },
      ]
    : [];
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: party.title,
      key: 'party',
      render: (_, line) => {
        const { code, name } = party.of(line);
        return <LineName>{shared.refLabel(code, name)}</LineName>;
      },
    },
    {
      title: old.numberTitle,
      key: 'number',
      render: (_, line) => (
        <>
          <Typography.Text strong>{old.number(line)}</Typography.Text>
          <LineNote figure>
            <span>{old.dateTitle}:</span> <span>{formatDate(old.date(line))}</span>
          </LineNote>
          <LineNote figure>
            <span>{text.dueDateLabel}:</span> <span>{formatDate(line.due_date)}</span>
          </LineNote>
        </>
      ),
    },
    {
      title: text.outstandingLabel,
      key: 'outstanding',
      align: 'right',
      render: (_, line) => money(line.outstanding_amount),
    },
    ...more,
    ...settlementColumns,
  ];
}
