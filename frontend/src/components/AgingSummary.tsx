import { HourglassMediumIcon } from '@phosphor-icons/react/dist/csr/HourglassMedium';
import { ClockCountdownIcon } from '@phosphor-icons/react/dist/csr/ClockCountdown';
import type { Icon as PhosphorIcon } from '@phosphor-icons/react';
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
  Icon: PhosphorIcon;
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
    Icon: ClockCountdownIcon,
    empty: text.noReceivables,
    creditLabel: messages.receivablesAging.creditLabel,
  };
  return (
    <HomeSection title={summary.title} Icon={summary.Icon} more={<OpenReport {...summary} />}>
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
    Icon: HourglassMediumIcon,
    empty: text.noPayables,
  };
  return (
    <HomeSection title={summary.title} Icon={summary.Icon} more={<OpenReport {...summary} />}>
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
  const groups = ageGroups.map(({ key, title: label }, index) => ({
    label,
    value: buckets[key],
    age: String(index),
  }));
  const [current, ...late] = groups;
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
  const share = (value: string) => `${String(wholePercentOf(value, buckets.total))}%`;
  // What each group is of all the open invoices: its colour in the bar above, and its percentage.
  const row = ({ label, value, age }: { label: string; value: string; age?: string }) => (
    <tr key={label}>
      <th scope="row" className={styles.group}>
        {age !== undefined && <span aria-hidden data-age={age} className={styles.dot} />}
        {label}
      </th>
      {figure(value)}
      <td className={styles.share} aria-hidden>
        {age !== undefined && isPositive(value) && share(value)}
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
      <div aria-hidden className={styles.stack}>
        {groups
          .filter(({ value }) => isPositive(value))
          .map(({ value, age }) => (
            <span key={age} data-age={age} style={{ width: share(value) }} />
          ))}
      </div>
      <table className={styles.ages} aria-label={title}>
        <tbody>{current !== undefined && row(current)}</tbody>
        <tbody className={styles.late}>
          <tr>
            <th scope="row" className={styles.overdue}>
              {text.overdue}
            </th>
            {figure(sumAmounts(late.map(({ value }) => value)))}
            <td className={styles.share} />
          </tr>
          {late.map(row)}
        </tbody>
        {deduction !== null && (
          <tbody className={styles.credit}>
            {row({ label: creditLabel ?? '', value: deduction })}
          </tbody>
        )}
      </table>
    </>
  );
}
