import { Link } from '@tanstack/react-router';
import { Table, Typography } from 'antd';

import { useMe } from '../hooks/useAuth';
import { useReceivablesAging } from '../hooks/useReports';
import { useOverdueSalesInvoices } from '../hooks/useSalesInvoices';
import type { ReceivablesAging, SalesInvoiceSummary } from '../lib/api/client';
import { today } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, sumAmounts } from '../lib/money';
import { canAny, receivablesAgingPermissions } from '../lib/permissions';
import { salesInvoices } from '../lib/sourceDocuments';
import { Amount } from './Amount';
import { CutText } from './CutText';
import styles from './Home.module.css';
import { HomeSection } from './HomeSection';
import { LoadedData } from './LoadedContent';

const text = messages.home;

/** How many Beranda names; the rest are a click away, in the queue. */
export const overdueShown = 5;

/** What Umur Piutang holds past due that is no Faktur Penjualan, in the order it is named. */
const otherKinds = ['CUSTOMER_DEPOSIT', 'OPENING_RECEIVABLE'] as const;

/**
 * One line for what else is past due, so the list and this add up to the late groups of Umur
 * Piutang (#846). Only for who may read that report, and from the same answer as its card.
 */
function OtherOverdue() {
  const me = useMe().data;
  const enabled = me !== undefined && canAny(me, receivablesAgingPermissions);
  const { data } = useReceivablesAging({ as_of: today() }, { enabled });
  return enabled && data !== undefined ? <OtherOverdueLine report={data} /> : null;
}

function OtherOverdueLine({ report: { customers, currency } }: { report: ReceivablesAging }) {
  const late = customers
    .flatMap(({ invoices }) => invoices)
    .filter(({ kind, days_overdue: days }) => kind !== 'SALES_INVOICE' && days > 0);
  if (late.length === 0) {
    return null;
  }
  const kinds = otherKinds
    .filter((kind) => late.some((each) => each.kind === kind))
    .map((kind) => messages.customerPayments.invoiceKind[kind]);
  const sum = sumAmounts(late.map(({ outstanding }) => outstanding));
  return (
    <Typography.Paragraph type="secondary" className={styles.padded ?? ''}>
      {text.otherOverdue(kinds)}
      <Link to="/sales/receivables-aging" className={styles.inSentence}>
        {text.otherOverdueTotal(late.length, formatAmount(sum, currency.minor_unit))}
      </Link>
    </Typography.Paragraph>
  );
}

/** The Faktur Penjualan longest past their due date, each with what is left of it. */
export function OverdueInvoices() {
  const query = useOverdueSalesInvoices(overdueShown);
  const total = query.data?.total ?? 0;
  return (
    <HomeSection
      title={text.overdueInvoices}
      more={
        total > 0 && (
          <Link to="/sales/invoices" search={{ page: 1, status: 'all', queue: 'OVERDUE' }}>
            {text.seeInvoices(total)}
          </Link>
        )
      }
    >
      <LoadedData message={text.overdueLoadFailed} query={query}>
        {({ items }) => (
          <>
            {items.length === 0 ? (
              <Typography.Paragraph type="secondary" className={styles.padded ?? ''}>
                {text.noOverdueInvoices}
              </Typography.Paragraph>
            ) : (
              <Table<SalesInvoiceSummary>
                aria-label={text.overdueInvoices}
                size="small"
                rowKey="id"
                pagination={false}
                tableLayout="fixed"
                // The fixed columns take 28rem, so the Pelanggan keeps room for a name.
                scroll={{ x: 'max(100%, 36rem)' }}
                dataSource={items}
                columns={[
                  {
                    key: 'customer',
                    title: messages.salesInvoices.customerLabel,
                    render: (_, { customer }) => <CutText whole={customer.name} />,
                  },
                  {
                    key: 'code',
                    title: messages.sourceDocument(salesInvoices.label).codeLabel,
                    width: '11rem',
                    render: (_, { id, number, draft_code }) => (
                      <Link {...salesInvoices.routes.detail(id)} className={styles.code}>
                        {number ?? draft_code}
                      </Link>
                    ),
                  },
                  {
                    key: 'days',
                    title: messages.documentList.overdueColumn,
                    width: '6rem',
                    align: 'end',
                    render: (_, { days_overdue: days }) => (
                      <span className={styles.late}>
                        {days === undefined ? '' : messages.documentList.days(days)}
                      </span>
                    ),
                  },
                  {
                    key: 'outstanding',
                    title: messages.settlement.outstandingColumn,
                    width: '11rem',
                    align: 'end',
                    render: (_, { outstanding, currency }) => (
                      <span className={styles.number}>
                        {outstanding !== undefined && (
                          <Amount shown={formatAmount(outstanding, currency.minor_unit)} />
                        )}
                      </span>
                    ),
                  },
                ]}
              />
            )}
            <OtherOverdue />
          </>
        )}
      </LoadedData>
    </HomeSection>
  );
}
