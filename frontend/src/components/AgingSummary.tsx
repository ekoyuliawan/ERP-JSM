import { Link } from '@tanstack/react-router';
import { Table, Typography, theme } from 'antd';
import type { ColumnsType } from 'antd/es/table';

import { useLoadFailure } from '../hooks/useLoadFailure';
import { usePayablesAging, useReceivablesAging } from '../hooks/useReports';
import { ageGroups, creditDeduction } from '../lib/aging';
import type { AgingAmounts, Currency } from '../lib/api/client';
import { today } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatStatementAmount, isPositive, wholePercentOf } from '../lib/money';
import { Amount } from './Amount';
import styles from './Home.module.css';
import { HomeSection } from './HomeSection';
import { LoadFailed } from './LoadFailed';
import { ContentOutline } from './LoadOutline';
import type { FailableQuery } from './LoadedContent';

const text = messages.home;

/** What the report of a side holds: what is owed by age, a credit to deduct, and what is left. */
interface Aged {
  currency: Currency;
  buckets: AgingAmounts;
  credit?: string;
  balance: string;
}

type Report = '/sales/receivables-aging' | '/purchasing/payables-aging';

/** One side of the table: Piutang or Utang, with the report its figures are of. */
interface Side {
  key: 'receivable' | 'payable';
  report: Report;
  reportName: string;
  title: string;
  empty: string;
  failed: string;
  query: FailableQuery & { data: Aged | undefined };
}

/** A line of the table: an age group, the Kredit Pelanggan, or the total. */
interface Line {
  key: keyof Omit<AgingAmounts, 'total'> | 'credit' | 'total';
  label: string;
}

function lines(withCredit: boolean): Line[] {
  return [
    ...ageGroups.map(({ key, title }) => ({ key, label: title })),
    ...(withCredit
      ? [{ key: 'credit' as const, label: messages.receivablesAging.creditLabel }]
      : []),
    { key: 'total', label: text.agingTotal },
  ];
}

/** What a side owes on one line; null where the line is not of that side. */
function figureOf({ buckets, credit, balance }: Aged, { key }: Line): string | null {
  if (key === 'total') {
    return balance;
  }
  return key === 'credit' ? creditDeduction(credit) : buckets[key];
}

/**
 * Umur Piutang and Umur Utang as of today, side by side in one table. Each bar is the group's share
 * of what that side's open documents add up to.
 */
export function AgingSummary({
  receivables,
  payables,
}: {
  receivables: boolean;
  payables: boolean;
}) {
  // A side a User may not read is not asked of the server.
  return receivables ? (
    <WithReceivables payables={payables} />
  ) : (
    <WithPayables receivables={undefined} />
  );
}

function WithReceivables({ payables }: { payables: boolean }) {
  // The report opens as of today, the date these figures are of.
  const query = useReceivablesAging({ as_of: today() });
  const side: Side = {
    key: 'receivable',
    report: '/sales/receivables-aging',
    reportName: text.aging,
    title: text.receivableColumn,
    empty: text.noReceivables,
    failed: text.agingLoadFailed,
    query: {
      ...query,
      data: query.data && { currency: query.data.currency, ...query.data.totals },
    },
  };
  return payables ? <WithPayables receivables={side} /> : <AgingTable sides={[side]} />;
}

function WithPayables({ receivables }: { receivables: Side | undefined }) {
  const query = usePayablesAging({ as_of: today() });
  const side: Side = {
    key: 'payable',
    report: '/purchasing/payables-aging',
    reportName: text.payables,
    title: text.payableColumn,
    empty: text.noPayables,
    failed: text.payablesLoadFailed,
    query: {
      ...query,
      data: query.data && {
        currency: query.data.currency,
        buckets: query.data.totals,
        balance: query.data.totals.total,
      },
    },
  };
  return <AgingTable sides={receivables === undefined ? [side] : [receivables, side]} />;
}

function AgingTable({ sides }: { sides: readonly Side[] }) {
  const title = sides.length > 1 ? text.agingBoth : (sides[0]?.reportName ?? text.agingBoth);
  const loaded = sides.flatMap(({ query: { data }, ...side }) =>
    data === undefined ? [] : [{ ...side, data }],
  );
  const credit = loaded.some(({ data }) => creditDeduction(data.credit) !== null);
  const columns: ColumnsType<Line> = [
    { key: 'age', title: text.ageColumn, dataIndex: 'label', rowScope: 'row', width: '11rem' },
    ...loaded.flatMap(({ key, report, reportName, title: name, data }): ColumnsType<Line> => [
      {
        key,
        align: 'end',
        title: (
          <Link to={report} aria-label={`${text.openAging} ${reportName}`}>
            {name}
          </Link>
        ),
        render: (_, line) => {
          const value = figureOf(data, line);
          return value === null ? (
            text.notApplicable
          ) : (
            <Link to={report} className={styles.figureLink}>
              <Amount shown={formatStatementAmount(value, data.currency.minor_unit)} />
            </Link>
          );
        },
      },
      {
        key: `${key}-share`,
        width: '22%',
        title: <span className={styles.hidden}>{text.shareColumn(name)}</span>,
        render: (_, { key: group }) =>
          group !== 'total' &&
          group !== 'credit' && (
            <span aria-hidden className={styles.meter}>
              {isPositive(data.buckets[group]) && (
                <span
                  className={group === 'current' ? styles.bar : styles.lateBar}
                  style={{
                    width: `${String(wholePercentOf(data.buckets[group], data.buckets.total))}%`,
                  }}
                />
              )}
            </span>
          ),
      },
    ]),
  ];
  return (
    <HomeSection
      title={title}
      more={
        loaded.length > 0 && (
          <Typography.Text type="secondary" className={styles.caption ?? ''}>
            {text.agingNote}
          </Typography.Text>
        )
      }
    >
      {sides.map((side) => (
        <SideFailure key={side.key} side={side} />
      ))}
      {loaded.length === 0 ? (
        sides.some(({ query }) => query.errorUpdateCount === 0) && <ContentOutline />
      ) : (
        <>
          <Table<Line>
            className={styles.aging ?? ''}
            aria-label={title}
            size="small"
            pagination={false}
            scroll={{ x: 'max-content' }}
            columns={columns}
            dataSource={lines(credit)}
            rowClassName={({ key }) => (key === 'total' ? (styles.totalRow ?? '') : '')}
          />
          {loaded
            .filter(
              ({ data }) =>
                !isPositive(data.buckets.total) && creditDeduction(data.credit) === null,
            )
            .map(({ key, empty }) => (
              <Typography.Paragraph key={key} type="secondary" className={styles.padded ?? ''}>
                {empty}
              </Typography.Paragraph>
            ))}
        </>
      )}
    </HomeSection>
  );
}

/** Why one side is missing from the table, with its own Coba lagi: the other side stays. */
function SideFailure({ side: { failed, query } }: { side: Side }) {
  const { token } = theme.useToken();
  const failure = useLoadFailure(query);
  return (
    failure !== null && (
      <LoadFailed message={failed} retry={[query]} style={{ margin: token.margin }} />
    )
  );
}
