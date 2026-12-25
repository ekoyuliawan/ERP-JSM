import { Link } from '@tanstack/react-router';
import { Spin, Typography } from 'antd';

import { useReceivablesAging } from '../hooks/useReports';
import { ageGroups, creditDeduction } from '../lib/aging';
import type { ReceivablesAging } from '../lib/api/client';
import { formatDate, today } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatStatementAmount, isPositive, sumAmounts, wholePercentOf } from '../lib/money';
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
  const [current, ...late] = ageGroups.map(({ key, title }) => ({
    key,
    label: title,
    value: buckets[key],
  }));
  const deduction = creditDeduction(credit);
  if (!isPositive(buckets.total) && deduction === null) {
    return <Typography.Paragraph type="secondary">{text.noReceivables}</Typography.Paragraph>;
  }
  const figure = (value: string) => (
    <td className={styles.number}>
      <Link to={report}>
        <Amount shown={formatStatementAmount(value, currency.minor_unit)} />
      </Link>
    </td>
  );
  // The bar is the group's share of what the open invoices add up to.
  const row = ({ label, value, bar }: { label: string; value: string; bar: boolean }) => (
    <tr key={label}>
      <th scope="row" className={styles.group}>
        {label}
      </th>
      {figure(value)}
      <td className={styles.meter} aria-hidden>
        {bar && isPositive(value) && (
          <span
            className={styles.bar}
            style={{ width: `${String(wholePercentOf(value, buckets.total))}%` }}
          />
        )}
      </td>
    </tr>
  );
  return (
    <>
      <p className={styles.total}>
        <span className={styles.totalLabel}>{text.agingAsOf(formatDate(as_of))}</span>
        <Link to={report} className={styles.figure}>
          <Amount shown={formatStatementAmount(balance, currency.minor_unit)} />
        </Link>
      </p>
      <table className={styles.ages} aria-label={text.aging}>
        <tbody>{current !== undefined && row({ ...current, bar: true })}</tbody>
        <tbody className={styles.late}>
          <tr>
            <th scope="row" className={styles.overdue}>
              {text.overdue}
            </th>
            {figure(sumAmounts(late.map(({ value }) => value)))}
            <td className={styles.meter} />
          </tr>
          {late.map(({ label, value }) => row({ label, value, bar: true }))}
        </tbody>
        {deduction !== null && (
          <tbody className={styles.credit}>
            {row({ label: aged.creditLabel, value: deduction, bar: false })}
          </tbody>
        )}
      </table>
    </>
  );
}
