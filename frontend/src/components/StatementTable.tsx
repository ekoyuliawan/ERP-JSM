import { Link } from '@tanstack/react-router';
import { Alert, Button, theme, type TableColumnsType } from 'antd';
import { useState } from 'react';

import type {
  AccountRef,
  BalanceSheetRow,
  CashFlowRow,
  ProfitAndLossRow,
  ReportAccount,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatStatementAmount } from '../lib/money';
import { sectionClass, totalRowClass } from './pageTable';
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
const emphasised: ReadonlySet<TableRow['kind']> = new Set(['HEADING', 'SUBTOTAL', 'TOTAL']);

/** The Buku Besar an Account links to: the statement's dates, and its Cost Center if any. */
export interface LedgerScope {
  date_from: string;
  date_to: string;
  cost_center_id?: string;
}

interface TableRow {
  key: string;
  kind: StatementRowKind | 'ACCOUNT';
  label: string;
  account?: AccountRef;
  amount: string | null;
  comparative: string | null;
  /** Whether the row holds Accounts that can be shown under it. */
  openable: boolean;
}

/** The report's rows, each opened one followed by its Accounts. */
function tableRows(rows: StatementSourceRow[], opened: ReadonlySet<string>): TableRow[] {
  return rows.flatMap((row) => {
    const reportRow: TableRow = {
      key: row.code,
      kind: row.kind,
      label: row.label,
      amount: row.amount,
      comparative: row.comparative_amount,
      openable: row.accounts.length > 0,
    };
    if (!opened.has(row.code)) {
      return [reportRow];
    }
    return [
      reportRow,
      ...row.accounts.map(({ account, amount, comparative_amount }): TableRow => ({
        key: `${row.code}/${account.id}`,
        kind: 'ACCOUNT',
        label: text.refLabel(account.code, account.name),
        account,
        amount,
        comparative: comparative_amount,
        openable: false,
      })),
    ];
  });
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
  /** Printed: every Report Line open, nothing to click. */
  printed?: boolean;
  /** Where Accounts link to in the Buku Besar; without it they are plain text. */
  ledger?: LedgerScope | undefined;
  loading: boolean;
}

/**
 * A financial statement whose Report Lines open to show their Akun Detail, each linking to
 * its Buku Besar. Negative figures are in parentheses.
 */
export function StatementTable({
  title,
  rows,
  minorUnit,
  amountTitle,
  comparativeTitle,
  ledger,
  printed = false,
  loading,
}: StatementTableProps) {
  const { token } = theme.useToken();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const opened = printed ? new Set(rows?.map((row) => row.code)) : chosen;
  const toggle = (key: string) => {
    setChosen((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) {
        next.add(key);
      }
      return next;
    });
  };
  const strong = (row: TableRow, content: string) =>
    emphasised.has(row.kind) ? <strong>{content}</strong> : content;
  const figure = (row: TableRow, amount: string | null) =>
    amount === null ? '' : strong(row, formatStatementAmount(amount, minorUnit));

  const accountName = ({ account, label }: TableRow) =>
    account === undefined || ledger === undefined ? (
      label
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
        {label}
      </Link>
    );
  const indented = (by: number, content: React.ReactNode) => (
    <div style={{ paddingLeft: by }}>{content}</div>
  );
  // On paper only an Akun is indented, under the Report Line it belongs to.
  const printedName = (row: TableRow) =>
    row.account === undefined ? (
      <ReportName>{strong(row, row.label)}</ReportName>
    ) : (
      indented(token.marginLG, <ReportName>{accountName(row)}</ReportName>)
    );
  // On screen a section heads its lines, which are indented under it, and their Akun further.
  const screenName = (row: TableRow) => {
    if (row.account !== undefined) {
      return indented(token.marginXL, <ReportName>{accountName(row)}</ReportName>);
    }
    if (row.kind === 'HEADING') {
      return (
        <ReportName>
          <span className={sectionClass}>{row.label}</span>
        </ReportName>
      );
    }
    if (emphasised.has(row.kind)) {
      return <ReportName>{strong(row, row.label)}</ReportName>;
    }
    return indented(
      token.marginMD,
      row.openable ? (
        <Button
          type="link"
          // As high as its words, so its row is as high as the others.
          style={{ padding: 0, height: 'auto' }}
          aria-expanded={opened.has(row.key)}
          onClick={() => {
            toggle(row.key);
          }}
        >
          {row.label}
        </Button>
      ) : (
        <ReportName>{row.label}</ReportName>
      ),
    );
  };

  const columns: TableColumnsType<TableRow> = [
    {
      title: text.descriptionLabel,
      key: 'label',
      render: (_, row) => (printed ? printedName(row) : screenName(row)),
    },
    {
      title: amountTitle,
      key: 'amount',
      align: 'right',
      render: (_, row) => figure(row, row.amount),
    },
  ];
  if (comparativeTitle !== undefined) {
    columns.push({
      title: comparativeTitle,
      key: 'comparative',
      align: 'right',
      render: (_, row) => figure(row, row.comparative),
    });
  }

  return (
    <ReportTable<TableRow>
      label={title}
      printed={printed}
      rowKey="key"
      columns={columns}
      dataSource={rows === undefined ? undefined : tableRows(rows, opened)}
      loading={loading}
      // Laporan Laba Rugi ends on a subtotal of its own, which is its final total.
      rowClassName={(row) =>
        row.kind === 'TOTAL' || row.key === 'NET_PROFIT' ? totalRowClass : ''
      }
    />
  );
}

/** Warns that some figures sit on no Report Line, linking to the Accounts that need one. */
export function UnmappedWarning({ message }: { message: string }) {
  const { token } = theme.useToken();
  return (
    <Alert
      type="warning"
      showIcon
      style={{ marginBottom: token.marginMD }}
      title={message}
      action={
        <Link to="/finance/accounts" search={{ unmapped: true }}>
          {text.unmappedLink}
        </Link>
      }
    />
  );
}
