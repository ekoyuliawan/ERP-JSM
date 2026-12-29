import { Link } from '@tanstack/react-router';
import { Table, Typography } from 'antd';

import { usePayablesAging } from '../hooks/useReports';
import type { PayablesAging } from '../lib/api/client';
import { addDays, formatDayMonth, today } from '../lib/dates';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount } from '../lib/money';
import { apBills, vendorDeposits } from '../lib/sourceDocuments';
import { Amount } from './Amount';
import { CutText } from './CutText';
import styles from './Home.module.css';
import { HomeSection } from './HomeSection';
import { LoadedData } from './LoadedContent';

const text = messages.home;

/** How many are named; the rest are in Umur Utang. */
const shown = 5;

/** How far ahead "segera" reaches, today included. Belum dikonfirmasi Finance JSM (spec #518). */
const daysAhead = 7;

type Bill = PayablesAging['vendors'][number]['bills'][number] & { vendor: string };

/** The open bills that fall due from today to seven days from now, the soonest first. */
function dueSoon({ vendors }: PayablesAging, from: string): Bill[] {
  const to = addDays(from, daysAhead);
  return vendors
    .flatMap(({ vendor, bills }) => bills.map((bill) => ({ ...bill, vendor: vendor.name })))
    .filter(({ due_date: due }) => due >= from && due <= to)
    .sort(
      (a, b) =>
        a.due_date.localeCompare(b.due_date) || compareAmounts(b.outstanding, a.outstanding),
    );
}

/** Where a bill opens: its own page, or the report for an old bill, which has none. */
function billAt({ kind, id }: Bill) {
  switch (kind) {
    case 'AP_BILL':
      return apBills.routes.detail(id);
    case 'VENDOR_DEPOSIT':
      return vendorDeposits.routes.detail(id);
    case 'OPENING_PAYABLE':
      return { to: '/purchasing/payables-aging' } as const;
  }
}

/** What has to be paid soon, from the same report as Umur Utang, so the two agree. */
export function DuePayables() {
  const asOf = today();
  const query = usePayablesAging({ as_of: asOf });
  return (
    <HomeSection title={text.duePayables}>
      <LoadedData message={text.payablesLoadFailed} query={query}>
        {(report) => {
          const due = dueSoon(report, asOf);
          if (due.length === 0) {
            return (
              <Typography.Paragraph type="secondary" className={styles.padded ?? ''}>
                {text.noDuePayables}
              </Typography.Paragraph>
            );
          }
          return (
            <>
              <Table<Bill>
                aria-label={text.duePayables}
                size="small"
                rowKey="id"
                pagination={false}
                tableLayout="fixed"
                scroll={{ x: 'max(100%, 20rem)' }}
                dataSource={due.slice(0, shown)}
                columns={[
                  {
                    key: 'vendor',
                    title: messages.nav.vendors,
                    render: (_, bill) => (
                      <Link {...billAt(bill)} className={styles.rowName}>
                        <CutText whole={bill.vendor} />
                      </Link>
                    ),
                  },
                  {
                    key: 'due',
                    title: text.dueColumn,
                    width: '5rem',
                    render: (_, { due_date: date }) => formatDayMonth(date),
                  },
                  {
                    key: 'outstanding',
                    title: messages.settlement.outstandingColumn,
                    width: '11rem',
                    align: 'end',
                    render: (_, { outstanding }) => (
                      <span className={styles.number}>
                        <Amount shown={formatAmount(outstanding, report.currency.minor_unit)} />
                      </span>
                    ),
                  },
                ]}
              />
              {due.length > shown && (
                <p className={styles.padded}>
                  <Link to="/purchasing/payables-aging">
                    {text.moreDuePayables(due.length - shown)}
                  </Link>
                </p>
              )}
            </>
          );
        }}
      </LoadedData>
    </HomeSection>
  );
}
