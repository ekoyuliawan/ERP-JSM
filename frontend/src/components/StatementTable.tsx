import { Link } from '@tanstack/react-router';
import { Alert, Button, theme, type TableColumnsType } from 'antd';
import { useState } from 'react';

import type {
  AccountRef,
  BalanceSheetRow,
  ProfitAndLossRow,
  ReportAccount,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatStatementAmount } from '../lib/money';
import { totalRowClass } from './pageTable';
import { ReportName, ReportTable } from './ReportTable';

const text = messages.reports;

type StatementRowKind = ProfitAndLossRow['kind'] | BalanceSheetRow['kind'];

/** A row of a financial statement as the API sends it: Laporan Laba Rugi or Neraca. */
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
  rows: StatementSourceRow[];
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
  const opened = printed ? new Set(rows.map((row) => row.code)) : chosen;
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

  const columns: TableColumnsType<TableRow> = [
    {
      title: text.descriptionLabel,
      key: 'label',
      render: (_, row) => {
        if (row.account !== undefined) {
          // Indented under the Report Line it belongs to.
          return (
            <div style={{ paddingLeft: token.marginLG }}>
              <ReportName>
                {ledger === undefined ? (
                  row.label
                ) : (
                  <Link
                    to="/finance/general-ledger"
                    search={{
                      account_id: row.account.id,
                      date_from: ledger.date_from,
                      date_to: ledger.date_to,
                      cost_center_id: ledger.cost_center_id ?? '',
                      page: 1,
                    }}
                  >
                    {row.label}
                  </Link>
                )}
              </ReportName>
            </div>
          );
        }
        if (row.openable && !printed) {
          return (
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
          );
        }
        return <ReportName>{strong(row, row.label)}</ReportName>;
      },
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
      dataSource={tableRows(rows, opened)}
      loading={loading}
      rowClassName={(row) => (row.kind === 'TOTAL' ? totalRowClass : '')}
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
