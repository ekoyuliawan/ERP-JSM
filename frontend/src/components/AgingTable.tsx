import { ConfigProvider, Table, type TableColumnsType } from 'antd';

import { useMediaQuery } from '../hooks/useMediaQuery';
import { ageGroups, creditDeduction } from '../lib/aging';
import type { AgingAmounts, AgingBill, AgingInvoice } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatStatementAmount } from '../lib/money';
import { documentPage, sourceDocumentOf } from '../lib/sourceDocuments';
import { longFiguresPaperTheme, windowQueries } from '../theme';
import { CutText } from './CutText';
import { DocumentNumber } from './DocumentNumber';
import { wholeClass } from './pageTable';
import { boundedClass, foldingHeadClass, growClass, pinnedEndClass } from './ReportSheet';
import { ReportName, ReportTable } from './ReportTable';

/** One open invoice or bill. */
export interface AgingLine {
  id: string;
  /** The kind of document it is, which its page is found by. */
  kind: AgingInvoice['kind'] | AgingBill['kind'];
  /** How the row names it. */
  label: string;
  /** Whether the label holds free text, which may have to wrap on paper. */
  freeText: boolean;
  date: string;
  dueDate: string;
  daysOverdue: number;
  bucket: AgingInvoice['bucket'];
  outstanding: string;
}

/** What one Pelanggan or Vendor is owed or owes. */
export interface AgingParty {
  id: string;
  code: string;
  name: string;
  lines: AgingLine[];
  /** The Kredit Pelanggan it holds; a Vendor holds none. */
  credit?: string;
  buckets: AgingAmounts;
  /** The buckets' total less the credit. */
  balance: string;
}

export interface AgingFigures {
  minorUnit: number;
  parties: AgingParty[];
  totals: { buckets: AgingAmounts; credit?: string; balance: string };
}

/** What a report calls itself and its columns and rows. */
export interface AgingText {
  title: string;
  partyColumn: string;
  dateColumn: string;
  dueDateLabel: string;
  daysOverdueLabel: string;
  amountLabel: string;
  creditLabel?: string;
  partyTotal: (code: string) => string;
  empty: string;
}

/** One line of the table: a party's heading, an open row, a credit deduction, or a party's total. */
type AgingRow =
  | { key: string; kind: 'party'; label: string }
  | { key: string; kind: 'line'; line: AgingLine }
  | { key: string; kind: 'credit'; amount: string }
  | { key: string; kind: 'total'; label: string; buckets: AgingAmounts; balance: string };

/** The Kredit Pelanggan row shows what is deducted, so it reads as a negative amount. */
function creditRow(key: string, credit: string | undefined): AgingRow[] {
  const amount = creditDeduction(credit);
  return amount === null ? [] : [{ key, kind: 'credit', amount }];
}

function rowsOf(parties: AgingParty[], text: AgingText): AgingRow[] {
  return parties.flatMap(({ id, code, name, lines, buckets, credit, balance }): AgingRow[] => [
    { key: `${id}:party`, kind: 'party', label: messages.reports.refLabel(code, name) },
    ...lines.map((line): AgingRow => ({ key: `${id}:${line.id}`, kind: 'line', line })),
    ...creditRow(`${id}:credit`, credit),
    { key: `${id}:total`, kind: 'total', label: text.partyTotal(code), buckets, balance },
  ]);
}

/** The longest amount, in letters, that ten columns on A4 hold in any typeface: 9.999.999.999,00. */
const longestOnPaper = 16;

/** Which columns stand before the ages: without the documents' own dates where room is short. */
const factCount = (dated: boolean) => (dated ? 4 : 3);

function columns(
  text: AgingText,
  minorUnit: number,
  printed: boolean,
  dated: boolean,
): TableColumnsType<AgingRow> {
  const money = (amount: string) => formatStatementAmount(amount, minorUnit);
  // A party's heading runs across the table; the other columns of its row give way.
  const cell = (row: AgingRow) => ({ colSpan: row.kind === 'party' ? 0 : 1 });
  const figure = (render: (row: AgingRow) => string) => (_: unknown, row: AgingRow) => render(row);
  const date = (render: (line: AgingLine) => string) => (_: unknown, row: AgingRow) =>
    row.kind === 'line' ? <span className={wholeClass}>{render(row.line)}</span> : '';
  return [
    {
      title: text.partyColumn,
      key: 'label',
      className: growClass,
      onCell: (row) => ({
        colSpan: row.kind === 'party' ? factCount(dated) + ageGroups.length + 1 : 1,
      }),
      render: (_, row) => {
        switch (row.kind) {
          case 'party':
            return (
              <ReportName whole={row.label}>
                <strong>{row.label}</strong>
              </ReportName>
            );
          case 'line': {
            if (!row.line.freeText) {
              return printed ? (
                row.line.label
              ) : (
                <LineLink line={row.line}>{row.line.label}</LineLink>
              );
            }
            // A number typed by hand can be as long as a name: on screen it is cut at a bound.
            return printed ? (
              // As wide as a number of the company's own, which is never broken in two.
              <div style={{ minWidth: '16ch' }}>
                <ReportName>{row.line.label}</ReportName>
              </div>
            ) : (
              <div className={boundedClass}>
                <LineLink line={row.line}>
                  <CutText whole={row.line.label} />
                </LineLink>
              </div>
            );
          }
          case 'credit':
            return text.creditLabel;
          case 'total':
            return <strong>{row.label}</strong>;
        }
      },
    },
    ...(dated
      ? [
          {
            title: <span className={foldingHeadClass}>{text.dateColumn}</span>,
            key: 'date',
            onCell: cell,
            render: date((line) => formatDate(line.date)),
          },
        ]
      : []),
    {
      title: text.dueDateLabel,
      key: 'due-date',
      onCell: cell,
      render: date((line) => formatDate(line.dueDate)),
    },
    {
      title: <span className={foldingHeadClass}>{text.daysOverdueLabel}</span>,
      key: 'days-overdue',
      align: 'right',
      onCell: cell,
      render: figure((row) => (row.kind === 'line' ? String(row.line.daysOverdue) : '')),
    },
    ...ageGroups.map(({ key, bucket, title }) => ({
      title,
      key,
      align: 'right' as const,
      onCell: cell,
      render: figure((row) => {
        if (row.kind === 'line') {
          return row.line.bucket === bucket ? money(row.line.outstanding) : '';
        }
        return row.kind === 'total' ? money(row.buckets[key]) : '';
      }),
    })),
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      className: pinnedEndClass,
      onCell: cell,
      render: (_, row) => {
        switch (row.kind) {
          case 'line':
            return money(row.line.outstanding);
          case 'credit':
            return money(row.amount);
          case 'total':
            return <strong>{money(row.balance)}</strong>;
          case 'party':
            return '';
        }
      },
    },
  ];
}

/** The row's document, linking to its page for a User who may open it. */
function LineLink({ line, children }: { line: AgingLine; children: React.ReactNode }) {
  const source = sourceDocumentOf(line.kind);
  return source === undefined ? (
    children
  ) : (
    <DocumentNumber page={documentPage(source, line.id)} className={wholeClass}>
      {children}
    </DocumentNumber>
  );
}

interface AgingTableProps {
  text: AgingText;
  /** Undefined while there is no report to show. */
  figures: AgingFigures | undefined;
  loading: boolean;
  printed?: boolean | undefined;
}

/**
 * An aging report: each party's open rows by age, its credit as a deduction, and its total, then the
 * total of every party.
 */
export function AgingTable({ text, figures, loading, printed = false }: AgingTableProps) {
  const minorUnit = figures?.minorUnit ?? 0;
  const money = (amount: string) => formatStatementAmount(amount, minorUnit);
  // An age is told by the due date. Paper and the Excel file always have both dates.
  const narrow = useMediaQuery(windowQueries.below1366);
  const dated = printed || !narrow;
  const facts = factCount(dated);
  // Paper does not scroll: ten columns of the longest amounts are set small enough to be whole.
  const longest = Math.max(
    0,
    ...Object.values(figures?.totals.buckets ?? {}).map((amount) => money(amount).length),
  );
  const paperTheme = printed && longest > longestOnPaper ? longFiguresPaperTheme : {};
  const last = facts + ageGroups.length;
  const table = (
    <ReportTable<AgingRow>
      label={text.title}
      printed={printed}
      rowKey="key"
      paper={{ bordered: true, size: 'small' }}
      columns={columns(text, minorUnit, printed, dated)}
      dataSource={figures === undefined ? undefined : rowsOf(figures.parties, text)}
      loading={loading}
      emptyText={text.empty}
      summary={() => {
        if (figures === undefined || figures.parties.length === 0) {
          return null;
        }
        const { buckets, credit, balance } = figures.totals;
        const deduction = creditDeduction(credit);
        // Every column has a cell of its own, as in the rows above.
        const blanks = (from: number, count: number) =>
          Array.from({ length: count }, (_, i) => (
            <Table.Summary.Cell key={from + i} index={from + i} />
          ));
        return (
          <>
            {deduction !== null && (
              <Table.Summary.Row>
                <Table.Summary.Cell index={0}>{text.creditLabel}</Table.Summary.Cell>
                {blanks(1, last - 1)}
                <Table.Summary.Cell index={last} align="right" className={pinnedEndClass}>
                  {money(deduction)}
                </Table.Summary.Cell>
              </Table.Summary.Row>
            )}
            <Table.Summary.Row aria-label={messages.reports.totalLabel}>
              <Table.Summary.Cell index={0}>
                <strong>{messages.reports.totalLabel}</strong>
              </Table.Summary.Cell>
              {blanks(1, facts - 1)}
              {ageGroups.map(({ key }, i) => (
                <Table.Summary.Cell key={key} index={i + facts} align="right">
                  <strong>{money(buckets[key])}</strong>
                </Table.Summary.Cell>
              ))}
              <Table.Summary.Cell index={last} align="right" className={pinnedEndClass}>
                <strong>{money(balance)}</strong>
              </Table.Summary.Cell>
            </Table.Summary.Row>
          </>
        );
      }}
    />
  );
  return <ConfigProvider theme={paperTheme}>{table}</ConfigProvider>;
}
