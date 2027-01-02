import { ConfigProvider, Table, type TableColumnsType } from 'antd';

import { useMediaQuery } from '../hooks/useMediaQuery';
import { usePrinting } from '../hooks/usePrinting';
import { ageGroups, creditDeduction } from '../lib/aging';
import type { AgingAmounts, AgingBill, AgingInvoice } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatStatementAmount } from '../lib/money';
import { documentPage, sourceDocumentOf } from '../lib/sourceDocuments';
import { wordsFit } from '../lib/words';
import { longFiguresPaperTheme, windowQueries } from '../theme';
import { CutText } from './CutText';
import { DocumentNumber } from './DocumentNumber';
import styles from './AgingTable.module.css';
import { wholeClass } from './pageTable';
import {
  boundedClass,
  foldingHeadClass,
  growClass,
  pinnedEndClass,
  unfilledClass,
} from './ReportSheet';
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

/** A row that ends a party's, which paper does not part from the one above. */
const closingClass = styles.closing ?? '';
/** The row that names a party, which paper keeps with its first line. */
const headingClass = styles.heading ?? '';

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

/** The longest that a window under 1366px holds beside the due date: 999.999.999.999,00. */
const longestBesideDueDate = 18;

/** Which facts of a document stand before the ages; where room is short, fewer of them. */
interface Facts {
  date: boolean;
  dueDate: boolean;
  daysOverdue: boolean;
}

/** The name, and the facts that are shown. */
const factCount = (shown: Facts) =>
  1 + Number(shown.date) + Number(shown.dueDate) + Number(shown.daysOverdue);

function columns(
  text: AgingText,
  minorUnit: number,
  printed: boolean,
  shown: Facts,
  unfilled: boolean,
): TableColumnsType<AgingRow> {
  const empty = unfilled ? ` ${unfilledClass}` : '';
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
        colSpan: row.kind === 'party' ? factCount(shown) + ageGroups.length + 1 : 1,
      }),
      render: (_, row) => {
        switch (row.kind) {
          case 'party':
            return (
              <ReportName whole={row.label}>
                <strong className={headingClass}>{row.label}</strong>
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
            // A number typed by hand can be as long as a name: on screen it is cut where there is
            // no more room for it.
            if (printed) {
              // A number is never broken in two (#814). Only one no sheet holds turns where it
              // must, beside room for a number of the company's own.
              return wordsFit(row.line.label) ? (
                row.line.label
              ) : (
                <div style={{ minWidth: '16ch' }}>
                  <ReportName>{row.line.label}</ReportName>
                </div>
              );
            }
            return (
              <div className={boundedClass}>
                <LineLink line={row.line}>
                  <CutText whole={row.line.label} />
                </LineLink>
              </div>
            );
          }
          case 'credit':
            return <span className={closingClass}>{text.creditLabel}</span>;
          case 'total':
            return <strong className={closingClass}>{row.label}</strong>;
        }
      },
    },
    ...(shown.date
      ? [
          {
            title: <span className={foldingHeadClass}>{text.dateColumn}</span>,
            key: 'date',
            onCell: cell,
            render: date((line) => formatDate(line.date)),
          },
        ]
      : []),
    ...(shown.dueDate
      ? [
          {
            title: text.dueDateLabel,
            key: 'due-date',
            onCell: cell,
            render: date((line) => formatDate(line.dueDate)),
          },
        ]
      : []),
    ...(shown.daysOverdue
      ? [
          {
            title: <span className={foldingHeadClass}>{text.daysOverdueLabel}</span>,
            key: 'days-overdue',
            align: 'right' as const,
            onCell: cell,
            render: figure((row) => (row.kind === 'line' ? String(row.line.daysOverdue) : '')),
          },
        ]
      : []),
    ...ageGroups.map(({ key, bucket, title }) => ({
      title,
      key,
      align: 'right' as const,
      className: empty,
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
      className: `${pinnedEndClass}${empty}`,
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

/**
 * The row's document, linking to its page for a User who may open it. A row of a Saldo Awal has no
 * page of its own: the report names it by its line, not by the Saldo Awal that holds it.
 */
function LineLink({ line, children }: { line: AgingLine; children: React.ReactNode }) {
  const opening = line.kind === 'OPENING_RECEIVABLE' || line.kind === 'OPENING_PAYABLE';
  const source = opening ? undefined : sourceDocumentOf(line.kind);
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
  const longest = Math.max(
    0,
    ...Object.values(figures?.totals.buckets ?? {}).map((amount) => money(amount).length),
    // The Jumlah of all ages can be a digit longer than any one of them.
    money(figures?.totals.balance ?? '0').length,
  );
  // An age is told by the due date, so a narrow window gives up the documents' own dates first,
  // and a narrower one the due date and the days past it too: the age groups still say how late.
  // Columns of long amounts give up the first sooner, where ten do not fit (#804), and amounts of
  // 13 digits the other two as well. Paper and the Excel file always have all.
  const below1240 = useMediaQuery(windowQueries.below1240);
  const below1366 = useMediaQuery(windowQueries.below1366);
  const below1600 = useMediaQuery(windowQueries.below1600);
  const long = longest > longestOnPaper;
  // Ctrl P draws the page on screen too, and its paper has what the window gave up (#814).
  const printing = usePrinting();
  const all = printed || printing;
  const noDueDate = below1240 || (below1366 && longest > longestBesideDueDate);
  const shown = {
    date: all || !(below1366 || (long && below1600)),
    dueDate: all || !noDueDate,
    daysOverdue: all || !noDueDate,
  };
  const facts = factCount(shown);
  // Paper does not scroll: ten columns of the longest amounts are set small enough to be whole.
  const paperTheme = all && long ? longFiguresPaperTheme : {};
  const last = facts + ageGroups.length;
  const table = (
    <ReportTable<AgingRow>
      label={text.title}
      printed={printed}
      rowKey="key"
      paper={{ bordered: true, size: 'small' }}
      columns={columns(text, minorUnit, printed, shown, figures?.parties.length === 0)}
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
