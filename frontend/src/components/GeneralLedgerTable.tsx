import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { Table, theme, Typography, type TableColumnsType } from 'antd';

import type { Balance, GeneralLedger, GeneralLedgerLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { usePrinting } from '../hooks/usePrinting';
import { narrowForWords, partyFirst, withoutNumber } from '../lib/journalWords';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { documentPage, sourceDocumentOf } from '../lib/sourceDocuments';
import { CutText } from './CutText';
import { DocumentNumber } from './DocumentNumber';
import { codeClass, wholeClass } from './pageTable';
import { fittedClass, growClass, ledgerClass, pinnedRowClass } from './ReportSheet';
import { ReportName, ReportTable } from './ReportTable';
import { StatusLabel } from './StatusLabel';

const text = messages.reports;

/** "12.500.000,50 D": the amount and the side it lies on; a zero balance has no side. */
function formatBalance(balance: Balance, minorUnit: number): string {
  const amount = formatAmount(balance.amount, minorUnit);
  return balance.side === undefined ? amount : `${amount}\u00a0${text.sideShort[balance.side]}`;
}

/**
 * A row of the ledger: its opening balance, a line with its place in the whole range, the words
 * that there is none, or its closing balance where that is no foot.
 */
type LedgerRow =
  | { key: string; kind: 'opening'; date: string; balance: Balance }
  | { key: string; kind: 'line'; line: GeneralLedgerLine }
  | { key: string; kind: 'empty' }
  | { key: string; kind: 'closing'; balance: Balance; totals: LedgerTotals };

/** The Debit and Kredit of every line of the range, already written as amounts. */
interface LedgerTotals {
  debit: string;
  credit: string;
}

const openingId = 'general-ledger-opening';
const closingId = 'general-ledger-closing';
/** The columns of a ledger that names a Pusat Biaya. */
const everyColumn = 7;
/** The Debit, Kredit and Saldo, before which the words of the closing balance end. */
const figureColumns = 3;

/** The words and the figure of the closing balance, the same in the foot and in a row. */
const closingLabel = <span id={closingId}>{text.closingBalance}</span>;

function closingFigure(balance: Balance, minorUnit: number) {
  return <strong aria-labelledby={closingId}>{formatBalance(balance, minorUnit)}</strong>;
}

function lineColumns(
  minorUnit: number,
  gap: number,
  printed: boolean,
  columnCount: number,
  narrow: boolean,
  iconAlone: boolean,
): TableColumnsType<LedgerRow> {
  const closingSpan = columnCount - figureColumns;
  const amountOn = (row: LedgerRow, side: GeneralLedgerLine['side']) => {
    if (row.kind === 'closing') {
      return <strong>{side === 'DEBIT' ? row.totals.debit : row.totals.credit}</strong>;
    }
    return row.kind === 'line' && row.line.side === side
      ? formatAmount(row.line.amount, minorUnit)
      : '';
  };
  // The words of an empty ledger and of its closing balance run across the table; the other
  // columns of their row give way.
  const spanned = (row: LedgerRow) => row.kind === 'empty' || row.kind === 'closing';
  const cell = (row: LedgerRow) => ({ colSpan: spanned(row) ? 0 : 1 });
  const amountCell = (row: LedgerRow) => ({ colSpan: row.kind === 'empty' ? 0 : 1 });
  const columns: TableColumnsType<LedgerRow> = [
    {
      title: text.dateLabel,
      key: 'date',
      onCell: (row) => ({
        colSpan: row.kind === 'empty' ? columnCount : row.kind === 'closing' ? closingSpan : 1,
      }),
      render: (_, row) => {
        switch (row.kind) {
          case 'opening':
            return <span className={wholeClass}>{formatDate(row.date)}</span>;
          case 'line':
            return <span className={wholeClass}>{formatDate(row.line.entry_date)}</span>;
          case 'empty':
            return text.ledgerEmpty;
          case 'closing':
            return <strong>{closingLabel}</strong>;
        }
      },
    },
    {
      title: text.sourceNumberLabel,
      key: 'source',
      onCell: cell,
      // A Jurnal Pembalik carries the number of the document it reverses, and links to it.
      render: (_, row) => {
        if (row.kind !== 'line') {
          return '';
        }
        // Paper has nothing to click.
        return printed ? (
          <span className={wholeClass}>{row.line.source_number}</span>
        ) : (
          <SourceLink line={row.line} />
        );
      },
    },
    // The journal's description, then the line's own memo when it has one.
    {
      title: text.descriptionLabel,
      key: 'description',
      className: `${growClass} ${ledgerClass}`,
      onCell: cell,
      render: (_, row) => {
        if (row.kind === 'opening') {
          return <span id={openingId}>{text.openingBalance}</span>;
        }
        if (row.kind !== 'line') {
          return '';
        }
        const { memo, entry_kind, source_number } = row.line;
        // Its number has its own column.
        const description = withoutNumber(row.line.description, source_number);
        const reversal = entry_kind === 'REVERSAL';
        const whole = [reversal ? text.reversal : undefined, description, memo]
          .filter((part) => part !== undefined)
          .join(' · ');
        const shown = narrow ? partyFirst(row.line.description, source_number) : description;
        // The label's words would leave a narrow Keterangan no room for the reason (#810).
        const iconOnly = reversal && iconAlone;
        return (
          <ReportName whole={whole} more={iconOnly || shown !== description}>
            {reversal && (
              <>
                {/* As far from the words after it as a label from its value. */}
                <span style={{ marginInlineEnd: iconOnly ? gap / 2 : gap }}>
                  <StatusLabel Icon={ArrowUUpLeftIcon} tone="attention" iconOnly={iconOnly}>
                    {text.reversal}
                  </StatusLabel>
                </span>{' '}
              </>
            )}
            <span>{shown}</span>
            {memo !== undefined && (
              // Grey under AntD's own look, which paper wears, is too faint to read.
              <Typography.Text {...(!printed && { type: 'secondary' as const })}>
                {' · '}
                <span>{memo}</span>
              </Typography.Text>
            )}
          </ReportName>
        );
      },
    },
    {
      title: text.costCenterLabel,
      key: costCenterKey,
      onCell: cell,
      render: (_, row) => {
        if (row.kind !== 'line' || row.line.cost_center === undefined) {
          return '';
        }
        const { code, name } = row.line.cost_center;
        if (printed) {
          return <ReportName>{text.refLabel(code, name)}</ReportName>;
        }
        return (
          <div className={fittedClass}>
            <CutText whole={text.refLabel(code, name)} />
          </div>
        );
      },
    },
    {
      title: text.debit,
      key: 'debit',
      align: 'right',
      onCell: amountCell,
      render: (_, row) => amountOn(row, 'DEBIT'),
    },
    {
      title: text.credit,
      key: 'credit',
      align: 'right',
      onCell: amountCell,
      render: (_, row) => amountOn(row, 'CREDIT'),
    },
    {
      title: text.balanceLabel,
      key: 'balance',
      align: 'right',
      onCell: (row) => ({ colSpan: row.kind === 'empty' ? 0 : 1 }),
      render: (_, row) => {
        switch (row.kind) {
          case 'opening':
            return (
              <strong aria-labelledby={openingId}>{formatBalance(row.balance, minorUnit)}</strong>
            );
          case 'line':
            return formatBalance(row.line.balance, minorUnit);
          case 'empty':
            return '';
          case 'closing':
            return closingFigure(row.balance, minorUnit);
        }
      },
    },
  ];
  // A column with nothing in it gives its room to the words beside it (#775).
  return columnCount === everyColumn
    ? columns
    : columns.filter((each) => each.key !== costCenterKey);
}

const costCenterKey = 'cost-center';

interface GeneralLedgerTableProps {
  /** Undefined while there is no ledger to show. */
  ledger: GeneralLedger | undefined;
  loading: boolean;
  /** Lines of the range before the first one shown. */
  before?: number;
  /** Where the closing balance stands: the table's foot, the row after its lines, or nowhere. */
  closing: 'foot' | 'row' | 'none';
  printed?: boolean;
}

/** The Buku Besar of one Account: its opening balance, its lines, and its closing balance. */
export function GeneralLedgerTable({
  ledger,
  loading,
  before = 0,
  closing,
  printed = false,
}: GeneralLedgerTableProps) {
  const { token } = theme.useToken();
  const minorUnit = ledger?.currency.minor_unit ?? 0;
  // Paper keeps its columns, which take two lines where they must.
  const costed = printed || (ledger?.items.some((line) => line.cost_center !== undefined) ?? true);
  const columnCount = costed ? everyColumn : everyColumn - 1;
  const closingSpan = columnCount - figureColumns;
  // Paper keeps every word.
  const narrow = useMediaQuery(narrowForWords) && !printed;
  // Ctrl P draws this page too, and paper keeps the label's words.
  const printing = usePrinting();
  return (
    <ReportTable<LedgerRow>
      label={text.generalLedgerTitle}
      printed={printed}
      rowKey="key"
      paper={{ bordered: true }}
      columns={lineColumns(
        minorUnit,
        token.marginXS,
        printed,
        columnCount,
        narrow,
        narrow && !printing,
      )}
      dataSource={
        ledger === undefined ? undefined : ledgerRows(ledger, before, closing === 'row', minorUnit)
      }
      loading={loading}
      rowClassName={(row) => (row.kind === 'opening' ? pinnedRowClass : '')}
      {...(ledger !== undefined &&
        closing === 'foot' && {
          summary: () => (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} colSpan={closingSpan}>
                {closingLabel}
              </Table.Summary.Cell>
              <Table.Summary.Cell index={closingSpan} align="right">
                {formatAmount(ledger.total_debit, minorUnit)}
              </Table.Summary.Cell>
              <Table.Summary.Cell index={closingSpan + 1} align="right">
                {formatAmount(ledger.total_credit, minorUnit)}
              </Table.Summary.Cell>
              <Table.Summary.Cell index={columnCount - 1} align="right">
                {closingFigure(ledger.closing_balance, minorUnit)}
              </Table.Summary.Cell>
            </Table.Summary.Row>
          ),
        })}
    />
  );
}

function ledgerRows(
  ledger: GeneralLedger,
  before: number,
  closed: boolean,
  minorUnit: number,
): LedgerRow[] {
  const opening: LedgerRow = {
    key: 'opening',
    kind: 'opening',
    date: ledger.date_from,
    balance: ledger.opening_balance,
  };
  const lines: LedgerRow[] = ledger.items.map((line, index) => ({
    key: String(before + index + 1),
    kind: 'line',
    line,
  }));
  const rows: LedgerRow[] = [
    opening,
    ...(lines.length === 0 ? [{ key: 'empty', kind: 'empty' as const }] : lines),
  ];
  if (closed) {
    rows.push({
      key: 'closing',
      kind: 'closing',
      balance: ledger.closing_balance,
      totals: {
        debit: formatAmount(ledger.total_debit, minorUnit),
        credit: formatAmount(ledger.total_credit, minorUnit),
      },
    });
  }
  return rows;
}

/** The source document's number, linking to it when it is a Source Document with a page. */
function SourceLink({ line }: { line: GeneralLedgerLine }) {
  const source = sourceDocumentOf(line.source_type);
  return source === undefined ? (
    line.source_number
  ) : (
    <DocumentNumber page={documentPage(source, line.source_id)} className={codeClass}>
      {line.source_number}
    </DocumentNumber>
  );
}
