import { Link } from '@tanstack/react-router';
import { Card, Typography } from 'antd';
import { type ReactNode, useId } from 'react';

import { useMe } from '../hooks/useAuth';
import { useCustomerCredit } from '../hooks/useCustomerCredit';
import { usePartyDebt } from '../hooks/usePartyDebts';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';
import type { Destination } from '../lib/sourceDocuments';
import { Amount } from './Amount';
import { LoadFailed } from './LoadFailed';
import styles from './PartyDebts.module.css';

const text = messages.partyDebts;

/** Sen of a queue with no row to say how many the Currency has. */
const minorUnit = 2;

/** The Piutang of a Pelanggan, for whoever may read their invoices. */
export function CustomerDebts({ record }: { record: { id: string } }) {
  const me = useMe().data;
  return me !== undefined && can(me, 'sales_invoice.read') ? <Receivable id={record.id} /> : null;
}

/** The Utang to a Vendor, for whoever may read their bills. */
export function VendorDebts({ record }: { record: { id: string } }) {
  const me = useMe().data;
  return me !== undefined && can(me, 'ap_bill.read') ? <Payable id={record.id} /> : null;
}

function Receivable({ id }: { id: string }) {
  const unpaid = usePartyDebt('customer', id, 'OPEN');
  const overdue = usePartyDebt('customer', id, 'OVERDUE');
  const credit = useCustomerCredit(id);
  const count = unpaid.data?.count ?? 0;
  return (
    <DebtCard
      title={text.receivable}
      note={text.invoicesOnly}
      failed={[unpaid, overdue, credit].filter(({ isError }) => isError)}
      more={
        count > 0 && (
          <Link
            to="/sales/invoices"
            search={{ page: 1, status: 'all', customer_id: id, queue: 'OPEN' }}
          >
            {text.invoices(count)}
          </Link>
        )
      }
    >
      <Figure label={text.unpaid} value={unpaid.data?.outstanding} unit={unpaid.data?.minorUnit} />
      <Figure
        label={text.overdue}
        value={overdue.data?.outstanding}
        unit={overdue.data?.minorUnit}
        to={
          (overdue.data?.count ?? 0) > 0
            ? {
                to: '/sales/invoices',
                search: { page: 1, status: 'all', customer_id: id, queue: 'OVERDUE' },
              }
            : undefined
        }
      />
      <Figure
        label={text.credit}
        value={credit.data?.available}
        unit={credit.data?.currency.minor_unit}
      />
    </DebtCard>
  );
}

function Payable({ id }: { id: string }) {
  const unpaid = usePartyDebt('vendor', id, 'OPEN');
  const overdue = usePartyDebt('vendor', id, 'OVERDUE');
  const count = unpaid.data?.count ?? 0;
  return (
    <DebtCard
      title={text.payable}
      note={text.billsOnly}
      failed={[unpaid, overdue].filter(({ isError }) => isError)}
      more={
        count > 0 && (
          <Link
            to="/purchasing/bills"
            search={{ page: 1, status: 'all', vendor_id: id, queue: 'OPEN' }}
          >
            {text.bills(count)}
          </Link>
        )
      }
    >
      <Figure label={text.unpaid} value={unpaid.data?.outstanding} unit={unpaid.data?.minorUnit} />
      <Figure
        label={text.overdue}
        value={overdue.data?.outstanding}
        unit={overdue.data?.minorUnit}
        to={
          (overdue.data?.count ?? 0) > 0
            ? {
                to: '/purchasing/bills',
                search: { page: 1, status: 'all', vendor_id: id, queue: 'OVERDUE' },
              }
            : undefined
        }
      />
    </DebtCard>
  );
}

function DebtCard({
  title,
  more,
  note,
  failed,
  children,
}: {
  title: string;
  more: ReactNode;
  note: string;
  failed: Parameters<typeof LoadFailed>[0]['retry'] & object;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <Card>
        <div className={styles.head}>
          <h2 id={id} className={styles.title}>
            {title}
          </h2>
          {more}
        </div>
        {failed.length > 0 && <LoadFailed message={text.loadFailed} retry={failed} />}
        <dl className={styles.figures}>{children}</dl>
        <Typography.Text type="secondary" className={styles.note ?? ''}>
          {note}
        </Typography.Text>
      </Card>
    </section>
  );
}

/** One figure of the card; blank while it loads or when it could not be. */
function Figure({
  label,
  value,
  unit = minorUnit,
  to,
}: {
  label: string;
  value: string | undefined;
  unit?: number | undefined;
  to?: Destination | undefined;
}) {
  const amount = value !== undefined && <Amount shown={formatAmount(value, unit)} />;
  return (
    <div className={styles.figure}>
      <dt>{label}</dt>
      <dd>
        {to === undefined ? (
          amount
        ) : (
          <Link {...to} className={styles.link}>
            {amount}
          </Link>
        )}
      </dd>
    </div>
  );
}
