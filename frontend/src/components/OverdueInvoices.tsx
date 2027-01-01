import { Link } from '@tanstack/react-router';
import { Table, Typography } from 'antd';

import { useOverdueSalesInvoices } from '../hooks/useSalesInvoices';
import type { SalesInvoiceSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { salesInvoices } from '../lib/sourceDocuments';
import { Amount } from './Amount';
import { CutText } from './CutText';
import styles from './Home.module.css';
import { HomeSection } from './HomeSection';
import { LoadedData } from './LoadedContent';

const text = messages.home;

/** How many Beranda names; the rest are a click away, in the queue. */
export const overdueShown = 5;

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
        {({ items }) =>
          items.length === 0 ? (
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
          )
        }
      </LoadedData>
    </HomeSection>
  );
}
