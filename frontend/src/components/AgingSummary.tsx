import { Link } from '@tanstack/react-router';
import { Typography } from 'antd';

import { usePayablesAging, useReceivablesAging } from '../hooks/useReports';
import { ageGroups, creditDeduction } from '../lib/aging';
import type { AgingAmounts, Currency } from '../lib/api/client';
import { formatDate, today } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatStatementAmount, isPositive, sumAmounts, wholePercentOf } from '../lib/money';
import { Amount } from './Amount';
import styles from './Home.module.css';
import { HomeSection } from './HomeSection';
import { LoadedData } from './LoadedContent';

const text = messages.home;

/** What the report of a side holds on a date: what is owed by age, a credit to deduct, and the rest. */
interface Aged {
  asOf: string;
  currency: Currency;
  buckets: AgingAmounts;
  credit?: string;
  balance: string;
}

/** Where a summary leads, and what it calls itself and its rows. */
interface Summary {
  report: '/sales/receivables-aging' | '/purchasing/payables-aging';
  title: string;
  empty: string;
  creditLabel?: string;
}

/** The way to the report, named after it so that the two are told apart. */
function OpenReport({ report, title }: Summary) {
  return (
    <Link to={report} aria-label={`${text.openAging} ${title}`}>
      {text.openAging}
    </Link>
  );
}

/** Umur Piutang as of today. */
export function ReceivablesSummary() {
  // The report opens as of today, the date these figures are of.
  const query = useReceivablesAging({ as_of: today() });
  const summary: Summary = {
    report: '/sales/receivables-aging',
    title: text.aging,
    empty: text.noReceivables,
    creditLabel: messages.receivablesAging.creditLabel,
  };
  return (
    <HomeSection title={summary.title} more={<OpenReport {...summary} />}>
      <LoadedData message={text.agingLoadFailed} query={query}>
        {({ as_of, currency, totals }) => (
          <Figures summary={summary} aged={{ asOf: as_of, currency, ...totals }} />
        )}
      </LoadedData>
    </HomeSection>
  );
}

/** Umur Utang as of today. */
export function PayablesSummary() {
  const query = usePayablesAging({ as_of: today() });
  const summary: Summary = {
    report: '/purchasing/payables-aging',
    title: text.payables,
    empty: text.noPayables,
  };
  return (
    <HomeSection title={summary.title} more={<OpenReport {...summary} />}>
      <LoadedData message={text.payablesLoadFailed} query={query}>
        {({ as_of, currency, totals }) => (
          <Figures
            summary={summary}
            aged={{ asOf: as_of, currency, buckets: totals, balance: totals.total }}
          />
        )}
      </LoadedData>
    </HomeSection>
  );
}

/** What is owed by age, the late groups under their own heading. */
function Figures({
  summary: { report, title, empty, creditLabel },
  aged: { asOf, currency, buckets, credit, balance },
}: {
  summary: Summary;
  aged: Aged;
}) {
  const [current, ...late] = ageGroups.map(({ key, title: label }) => ({
    key,
    label,
    value: buckets[key],
  }));
  const deduction = creditDeduction(credit);
  if (!isPositive(buckets.total) && deduction === null) {
    return <Typography.Paragraph type="secondary">{empty}</Typography.Paragraph>;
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
        <span className={styles.totalLabel}>{text.agingAsOf(formatDate(asOf))}</span>
        <Link to={report} className={styles.figure}>
          <Amount shown={formatStatementAmount(balance, currency.minor_unit)} />
        </Link>
      </p>
      <table className={styles.ages} aria-label={title}>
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
            {row({ label: creditLabel ?? '', value: deduction, bar: false })}
          </tbody>
        )}
      </table>
    </>
  );
}
