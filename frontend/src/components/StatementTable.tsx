import { Link } from '@tanstack/react-router';
import { Alert, Button, Table, theme, Typography, type TableColumnsType } from 'antd';
import { useState } from 'react';

import type {
  AccountRef,
  BalanceSheetRow,
  CashFlowRow,
  ProfitAndLossRow,
  ReportAccount,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatPercentOf, formatStatementAmount, isPositive, subtractAmounts } from '../lib/money';
import { CutText } from './CutText';
import { groupHeadClass, sectionClass, totalRowClass, wholeClass } from './pageTable';
import { bandRowClass, comparedClass, growClass } from './ReportSheet';
import { ReportName, ReportTable } from './ReportTable';

const text = messages.reports;

type StatementRowKind = ProfitAndLossRow['kind'] | BalanceSheetRow['kind'] | CashFlowRow['kind'];

/** A row of a financial statement as the API sends it: Laba Rugi, Neraca or Arus Kas. */
export interface StatementSourceRow {
  kind: StatementRowKind;
  code: string;
  label: string;
  /** Null for a heading, which carries no figures. */
  amount: string | null;
  comparative_amount: string | null;
  accounts: ReportAccount[];
}

/** Rows whose figures are sums of the rows above them, shown in bold. */
const emphasised: ReadonlySet<TableRow['kind']> = new Set([
  'HEADING',
  'SUBTOTAL',
  'TOTAL',
  'LINE_TOTAL',
]);

/** Rows that head or sum up a part of a statement, set apart from its lines on screen. */
const banded: ReadonlySet<TableRow['kind']> = new Set(['HEADING', 'GROUP', 'SUBTOTAL', 'TOTAL']);

/** The Buku Besar an Account links to: the statement's dates, and its Cost Center if any. */
export interface LedgerScope {
  date_from: string;
  date_to: string;
  cost_center_id?: string;
}

interface TableRow {
  key: string;
  /**
   * GROUP heads the Akun of an open Report Line, LINE_TOTAL closes them with its figures, and NOTE
   * explains the line over it.
   */
  kind: StatementRowKind | 'ACCOUNT' | 'GROUP' | 'LINE_TOTAL' | 'NOTE';
  label: string;
  account?: AccountRef;
  amount: string | null;
  comparative: string | null;
  /** Whether the row holds Accounts that can be shown under it. */
  openable: boolean;
}

function lineRow(row: StatementSourceRow): TableRow {
  return {
    key: row.code,
    kind: row.kind,
    label: row.label,
    amount: row.amount,
    comparative: row.comparative_amount,
    openable: row.accounts.length > 0,
  };
}

function accountRows(row: StatementSourceRow): TableRow[] {
  return row.accounts.map(({ account, amount, comparative_amount }): TableRow => ({
    key: `${row.code}/${account.id}`,
    kind: 'ACCOUNT',
    label: text.refLabel(account.code, account.name),
    account,
    amount,
    comparative: comparative_amount,
    openable: false,
  }));
}

/** What is said under Kredit pelanggan, which the Piutang Usaha of the Buku Besar is less (#775). */
function noteRows(row: StatementSourceRow): TableRow[] {
  const held = [row.amount, row.comparative_amount].some(
    (each) => each !== null && isPositive(each),
  );
  return row.kind === 'CUSTOMER_CREDIT' && held
    ? [
        {
          key: `${row.code}/note`,
          kind: 'NOTE',
          label: text.customerCreditNote,
          amount: null,
          comparative: null,
          openable: false,
        },
      ]
    : [];
}

/**
 * The report's rows. On screen an open line heads its Accounts and is totalled under them; on paper
 * it keeps its figures above them.
 */
function tableRows(
  rows: StatementSourceRow[],
  isOpen: (code: string) => boolean,
  printed: boolean,
): TableRow[] {
  return rows.flatMap((row) => {
    const reportRow = lineRow(row);
    if (!reportRow.openable || !isOpen(row.code)) {
      return [reportRow, ...noteRows(row)];
    }
    if (printed) {
      return [reportRow, ...accountRows(row)];
    }
    return [
      { ...reportRow, kind: 'GROUP' as const, amount: null, comparative: null },
      ...accountRows(row),
      {
        ...reportRow,
        key: `${row.code}/total`,
        kind: 'LINE_TOTAL' as const,
        label: text.totalOf(row.label),
        openable: false,
      },
    ];
  });
}

interface FigureColumn {
  key: string;
  title: string;
  value: (row: TableRow) => string;
}

interface StatementTableProps {
  /** The statement's title, which names the box the table scrolls in. */
  title: string;
  /** Undefined while there is no report to show. */
  rows: StatementSourceRow[] | undefined;
  minorUnit: number;
  amountTitle: string;
  /** Title of the comparative column; without it there is no such column. */
  comparativeTitle?: string | undefined;
  /** Laporan Laba Rugi: each figure as a share of Pendapatan, and the change from the comparative. */
  analysed?: boolean;
  /** Whether Akun Detail stand under their lines until the User closes one. */
  accountsShown?: boolean;
  /** Printed: every Report Line open, nothing to click. */
  printed?: boolean;
  /** Where Accounts link to in the Buku Besar; without it they are plain text. */
  ledger?: LedgerScope | undefined;
  loading: boolean;
}

/**
 * A financial statement whose Report Lines show their Akun Detail, each linking to its Buku Besar,
 * and whose final total stands at its foot. Negative figures are in parentheses.
 */
export function StatementTable({
  title,
  rows,
  minorUnit,
  amountTitle,
  comparativeTitle,
  analysed = false,
  accountsShown = false,
  ledger,
  printed = false,
  loading,
}: StatementTableProps) {
  const { token } = theme.useToken();
  // The lines the User set the other way from the rest.
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set());
  const isOpen = (code: string) => printed || accountsShown !== turned.has(code);
  const toggle = (key: string) => {
    setTurned((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) {
        next.add(key);
      }
      return next;
    });
  };

  // The final total of a statement stands at its foot, whatever is scrolled to; on paper it ends
  // the rows. Laporan Laba Rugi ends on a subtotal of its own, which is its final total.
  const isFinal = (row: { kind: string; code: string }) =>
    row.kind === 'TOTAL' || row.code === 'NET_PROFIT';
  const last = rows?.at(-1);
  const final = !printed && last !== undefined && isFinal(last) ? lineRow(last) : undefined;
  const bodyRows =
    rows === undefined
      ? undefined
      : tableRows(final === undefined ? rows : rows.slice(0, -1), isOpen, printed);

  const money = (amount: string | null) =>
    amount === null ? '' : formatStatementAmount(amount, minorUnit);
  const revenue = rows?.find((row) => row.code === 'REVENUE')?.amount;
  const share = (amount: string | null) => {
    if (amount === null) {
      return '';
    }
    // A share of no revenue, or of a negative one, says nothing.
    return revenue === undefined || revenue === null || !isPositive(revenue)
      ? text.noValue
      : (formatPercentOf(amount, revenue) ?? text.noValue);
  };
  const columns: FigureColumn[] = [
    { key: 'amount', title: amountTitle, value: (row) => money(row.amount) },
  ];
  if (analysed) {
    columns.push({
      key: 'share',
      title: text.revenueShare,
      value: (row) => share(row.amount),
    });
  }
  if (comparativeTitle !== undefined) {
    columns.push({
      key: 'comparative',
      title: comparativeTitle,
      value: (row) => money(row.comparative),
    });
  }
  if (analysed && comparativeTitle !== undefined) {
    const compared = ({ amount, comparative }: TableRow) =>
      amount === null || comparative === null ? undefined : { amount, comparative };
    columns.push(
      {
        key: 'difference',
        title: text.difference,
        value: (row) => {
          const both = compared(row);
          return both === undefined ? '' : money(subtractAmounts(both.amount, both.comparative));
        },
      },
      {
        key: 'change',
        title: text.change,
        value: (row) => {
          const both = compared(row);
          return both === undefined
            ? ''
            : (formatPercentOf(
                subtractAmounts(both.amount, both.comparative),
                both.comparative,
                true,
              ) ?? text.noValue);
        },
      },
    );
  }

  const strong = (row: TableRow, content: string) =>
    emphasised.has(row.kind) ? <strong>{content}</strong> : content;
  const indented = (by: number, content: React.ReactNode) => (
    <div style={{ paddingLeft: by }}>{content}</div>
  );
  const ledgerLink = (account: AccountRef, content: React.ReactNode) =>
    ledger === undefined ? (
      content
    ) : (
      <Link
        to="/finance/general-ledger"
        search={{
          account_id: account.id,
          date_from: ledger.date_from,
          date_to: ledger.date_to,
          cost_center_id: ledger.cost_center_id ?? '',
          page: 1,
        }}
      >
        {content}
      </Link>
    );
  // On paper only an Akun is indented, under the Report Line it belongs to.
  const printedName = (row: TableRow) =>
    row.account === undefined ? (
      // A heading, and a line whose Akun follow it, head the rows under them.
      <div className={row.kind === 'HEADING' || row.openable ? groupHeadClass : undefined}>
        <ReportName>{strong(row, row.label)}</ReportName>
      </div>
    ) : (
      indented(token.marginLG, <ReportName>{ledgerLink(row.account, row.label)}</ReportName>)
    );
  // Under sections, as in Neraca, a line and its total stand in from the heading.
  const inset = rows?.some((row) => row.kind === 'HEADING') === true ? token.marginMD : 0;
  // Faint ink does not read on paper.
  const noteName = (row: TableRow) =>
    indented(
      printed ? token.marginLG : inset,
      <Typography.Text {...(!printed && { type: 'secondary' })} style={{ whiteSpace: 'normal' }}>
        {row.label}
      </Typography.Text>,
    );
  const screenName = (row: TableRow) => {
    if (row.account !== undefined) {
      return indented(
        inset + token.marginLG,
        ledger === undefined ? (
          <ReportName>{row.label}</ReportName>
        ) : (
          // The link is around the cut text, so its focus ring is not cut off.
          <ReportName>{ledgerLink(row.account, <CutText whole={row.label} />)}</ReportName>
        ),
      );
    }
    if (row.kind === 'HEADING') {
      return (
        <ReportName whole={row.label}>
          <span className={sectionClass}>{row.label}</span>
        </ReportName>
      );
    }
    if (row.kind === 'SUBTOTAL' || row.kind === 'TOTAL') {
      return <ReportName whole={row.label}>{strong(row, row.label)}</ReportName>;
    }
    return indented(
      inset,
      row.openable ? (
        <Button
          type="link"
          // As high as its words, so its row is as high as the others. A heading of its Akun
          // reads as one.
          style={{
            padding: 0,
            height: 'auto',
            ...(row.kind === 'GROUP' && {
              color: token.colorText,
              fontWeight: token.fontWeightStrong,
            }),
          }}
          aria-expanded={isOpen(row.key)}
          onClick={() => {
            toggle(row.key);
          }}
        >
          {row.label}
        </Button>
      ) : (
        <ReportName whole={row.label}>{strong(row, row.label)}</ReportName>
      ),
    );
  };

  const firstTitle = printed ? text.descriptionLabel : text.accountLabel;
  return (
    <ReportTable<TableRow>
      label={title}
      printed={printed}
      emptyText={text.statementEmpty}
      rowKey="key"
      columns={[
        {
          title: firstTitle,
          key: 'label',
          className: comparativeTitle === undefined ? growClass : `${growClass} ${comparedClass}`,
          // A note runs across the columns of figures, which it has none of.
          onCell: (row) => ({ colSpan: row.kind === 'NOTE' ? columns.length + 1 : 1 }),
          render: (_, row) =>
            row.kind === 'NOTE' ? noteName(row) : printed ? printedName(row) : screenName(row),
        },
        ...columns.map(({ key, title: heading, value }): TableColumnsType<TableRow>[number] => ({
          title: printed ? <RangeHeading range={heading} /> : heading,
          key,
          align: 'right',
          onCell: (row) => ({ colSpan: row.kind === 'NOTE' ? 0 : 1 }),
          render: (_, row) => strong(row, value(row)),
        })),
      ]}
      dataSource={bodyRows}
      loading={loading}
      rowClassName={(row) =>
        [
          !printed && banded.has(row.kind) && bandRowClass,
          (row.kind === 'TOTAL' || row.key === 'NET_PROFIT') && totalRowClass,
        ]
          .filter(Boolean)
          .join(' ')
      }
      {...(final !== undefined && {
        summary: () => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0}>
              <strong>{final.label}</strong>
            </Table.Summary.Cell>
            {columns.map(({ key, value }, index) => (
              <Table.Summary.Cell key={key} index={index + 1} align="right">
                <strong>{value(final)}</strong>
              </Table.Summary.Cell>
            ))}
          </Table.Summary.Row>
        ),
      })}
    />
  );
}

/**
 * A column head of paper, which turns to a second line at the dash between two dates and nowhere
 * else, never leaving a year behind.
 */
function RangeHeading({ range }: { range: string }) {
  const [from, to] = range.split(' – ');
  if (to === undefined) {
    return <span className={wholeClass}>{range}</span>;
  }
  return (
    <>
      <span className={wholeClass}>{from} –</span> <span className={wholeClass}>{to}</span>
    </>
  );
}

/** Warns that some figures sit on no Report Line, linking to the Accounts that need one. */
export function UnmappedWarning({ message }: { message: string }) {
  return (
    <Alert
      type="warning"
      showIcon
      title={message}
      action={
        <Link to="/finance/accounts" search={{ unmapped: true }}>
          {text.unmappedLink}
        </Link>
      }
    />
  );
}
