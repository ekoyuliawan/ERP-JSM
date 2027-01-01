import { Link } from '@tanstack/react-router';
import { Table, type TableColumnsType } from 'antd';

import type { TrialBalance, TrialBalanceRow } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatAmount, isPositive, subtractAmounts } from '../lib/money';
import { CutText } from './CutText';
import { growClass, unfilledClass } from './ReportSheet';
import { ReportName, ReportTable } from './ReportTable';

const text = messages.reports;

type Amounts = TrialBalance['totals'];
type AmountKey = keyof Amounts;

/** Each pair of columns, Debit first, under the heading it belongs to. */
const columnPairs: { title: string; debit: AmountKey; credit: AmountKey }[] = [
  { title: text.openingGroup, debit: 'opening_debit', credit: 'opening_credit' },
  { title: text.movementGroup, debit: 'debit', credit: 'credit' },
  { title: text.closingGroup, debit: 'closing_debit', credit: 'closing_credit' },
];

const amountKeys = columnPairs.flatMap(({ debit, credit }) => [debit, credit]);

export function isBalanced(totals: Amounts): boolean {
  return columnPairs.every(
    ({ debit, credit }) => subtractAmounts(totals[debit], totals[credit]) === '0',
  );
}

/** The dates of the report, which the Buku Besar an Account links to is read for. */
export interface TrialBalanceLedger {
  date_from: string;
  date_to: string;
}

function columns(
  minorUnit: number,
  ledger: TrialBalanceLedger | undefined,
  unfilled: boolean,
): TableColumnsType<TrialBalanceRow> {
  const figure = { align: 'right' as const, ...(unfilled && { className: unfilledClass }) };
  // A zero sits blank, so each balance stands out in the column of its side.
  const amount = (key: AmountKey) => (_: unknown, row: TrialBalanceRow) =>
    isPositive(row[key]) ? formatAmount(row[key], minorUnit) : '';
  return [
    {
      title: text.accountLabel,
      key: 'account',
      className: growClass,
      render: (_, { account }) => {
        const label = text.refLabel(account.code, account.name);
        return (
          <ReportName>
            {ledger === undefined ? (
              label
            ) : (
              // The link is around the cut text, so its focus ring is not cut off.
              <Link
                to="/finance/general-ledger"
                search={{ account_id: account.id, ...ledger, cost_center_id: '', page: 1 }}
              >
                <CutText whole={label} />
              </Link>
            )}
          </ReportName>
        );
      },
    },
    ...columnPairs.map(({ title, debit, credit }) => ({
      title,
      key: title,
      children: [
        { title: text.debit, key: debit, ...figure, render: amount(debit) },
        { title: text.credit, key: credit, ...figure, render: amount(credit) },
      ],
    })),
  ];
}

interface TrialBalanceTableProps {
  /** Undefined while there is no report to show. */
  data: TrialBalance | undefined;
  loading: boolean;
  printed?: boolean;
  /** Where Accounts link to in the Buku Besar; without it they are plain text. */
  ledger?: TrialBalanceLedger | undefined;
}

/** The Neraca Saldo: each Account's opening balance, movement, and closing balance, and their Total. */
export function TrialBalanceTable({ data, loading, printed, ledger }: TrialBalanceTableProps) {
  const minorUnit = data?.currency.minor_unit ?? 0;
  return (
    <ReportTable<TrialBalanceRow>
      label={text.trialBalanceTitle}
      printed={printed}
      rowKey={(row) => row.account.id}
      paper={{ bordered: true }}
      columns={columns(minorUnit, ledger, data?.rows.length === 0)}
      dataSource={data?.rows}
      loading={loading}
      emptyText={text.trialBalanceEmpty}
      summary={() =>
        data !== undefined && (
          <Table.Summary.Row aria-label={text.totalLabel}>
            <Table.Summary.Cell index={0}>
              <strong>{text.totalLabel}</strong>
            </Table.Summary.Cell>
            {amountKeys.map((key, i) => (
              <Table.Summary.Cell key={key} index={i + 1} align="right">
                <strong>{formatAmount(data.totals[key], minorUnit)}</strong>
              </Table.Summary.Cell>
            ))}
          </Table.Summary.Row>
        )
      }
    />
  );
}
