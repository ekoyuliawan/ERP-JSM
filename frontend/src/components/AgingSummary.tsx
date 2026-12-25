import { Link } from '@tanstack/react-router';
import { Spin, Typography } from 'antd';

import { useReceivablesAging } from '../hooks/useReports';
import type { ReceivablesAging } from '../lib/api/client';
import { formatDate, today } from '../lib/dates';
import { messages } from '../lib/messages';
import {
  formatStatementAmount,
  isPositive,
  subtractAmounts,
  sumAmounts,
  wholePercentOf,
} from '../lib/money';
import { Amount } from './Amount';
import styles from './Home.module.css';
import { HomeSection } from './HomeSection';
import { LoadedContent } from './LoadedContent';

const text = messages.home;
const aged = messages.receivablesAging;
// The report opens as of today, the date these figures are of.
const report = '/sales/receivables-aging';

/** Umur Piutang as of today: what is owed by age, the late groups under their own heading. */
export function AgingSummary() {
  const query = useReceivablesAging({ as_of: today() });
  return (
    <HomeSection title={text.aging} more={<Link to={report}>{text.openAging}</Link>}>
      <LoadedContent message={text.agingLoadFailed} query={query}>
        {() => (query.data === undefined ? <Spin /> : <Figures report={query.data} />)}
      </LoadedContent>
    </HomeSection>
  );
}

function Figures({ report: { as_of, currency, totals } }: { report: ReceivablesAging }) {
  const { buckets, credit, balance } = totals;
  const late = [
    { label: aged.days1To30, amount: buckets.days_1_30 },
    { label: aged.days31To60, amount: buckets.days_31_60 },
    { label: aged.days61To90, amount: buckets.days_61_90 },
    { label: aged.over90, amount: buckets.over_90 },
  ];
  const all = sumAmounts([buckets.current, ...late.map(({ amount }) => amount)]);
  if (!isPositive(all) && credit === '0') {
    return <Typography.Paragraph type="secondary">{text.noReceivables}</Typography.Paragraph>;
  }
  const amount = (value: string) => (
    <Amount shown={formatStatementAmount(value, currency.minor_unit)} />
  );
  const row = ({ label, value, part }: { label: string; value: string; part?: string }) => (
    <tr key={label}>
      <th scope="row" className={styles.group}>
        {label}
      </th>
      <td className={styles.number}>
        <Link to={report}>{amount(value)}</Link>
      </td>
      <td className={styles.meter} aria-hidden>
        {part !== undefined && isPositive(part) && (
          <span className={styles.bar} style={{ width: `${String(wholePercentOf(part, all))}%` }} />
        )}
      </td>
    </tr>
  );
  return (
    <>
      <p className={styles.total}>
        <span className={styles.totalLabel}>{text.agingAsOf(formatDate(as_of))}</span>
        <Link to={report} className={styles.figure}>
          {amount(balance)}
        </Link>
      </p>
      <table className={styles.ages} aria-label={text.aging}>
        <tbody>
          {row({ label: aged.current, value: buckets.current, part: buckets.current })}
          <tr>
            <th scope="colgroup" colSpan={3} className={styles.overdue}>
              {text.overdue}
            </th>
          </tr>
          {late.map(({ label, amount: value }) => row({ label, value, part: value }))}
          {credit !== '0' && row({ label: aged.creditLabel, value: subtractAmounts('0', credit) })}
        </tbody>
      </table>
    </>
  );
}
