import { Link } from '@tanstack/react-router';
import { Card, Typography } from 'antd';
import { type ReactNode, useId } from 'react';

import { useMe } from '../hooks/useAuth';
import { useCustomerCredit } from '../hooks/useCustomerCredit';
import { type Debt, useBillMinorUnit, usePartyDebt } from '../hooks/usePartyDebts';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';
import type { Destination } from '../lib/sourceDocuments';
import { Amount } from './Amount';
import { LoadFailed } from './LoadFailed';
import styles from './PartyDebts.module.css';

const text = messages.partyDebts;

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
  const unit = credit.data?.currency.minor_unit ?? unitOf(unpaid.data, overdue.data);
  return (
    <DebtCard
      title={text.receivable}
      note={text.invoicesOnly}
      failed={[unpaid, overdue, credit].filter(failedToLoad)}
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
      <Figure label={text.unpaid} value={unpaid.data?.outstanding} unit={unit} />
      <Figure
        label={text.overdue}
        value={overdue.data?.outstanding}
        unit={unit}
        to={
          (overdue.data?.count ?? 0) > 0
            ? {
                to: '/sales/invoices',
                search: { page: 1, status: 'all', customer_id: id, queue: 'OVERDUE' },
              }
            : undefined
        }
      />
      <Figure label={text.credit} value={credit.data?.available} unit={unit} />
    </DebtCard>
  );
}

function Payable({ id }: { id: string }) {
  const unpaid = usePartyDebt('vendor', id, 'OPEN');
  const overdue = usePartyDebt('vendor', id, 'OVERDUE');
  const count = unpaid.data?.count ?? 0;
  const empty = unpaid.data?.count === 0 && overdue.data?.count === 0;
  const anyBill = useBillMinorUnit(empty);
  // No sum is written before it is known with how many decimals.
  const waiting = empty && anyBill.isPending;
  const unit = empty ? (anyBill.data ?? 0) : unitOf(unpaid.data, overdue.data);
  return (
    <DebtCard
      title={text.payable}
      note={text.billsOnly}
      failed={[unpaid, overdue].filter(failedToLoad)}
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
      <Figure
        label={text.unpaid}
        value={waiting ? undefined : unpaid.data?.outstanding}
        unit={unit}
      />
      <Figure
        label={text.overdue}
        value={waiting ? undefined : overdue.data?.outstanding}
        unit={unit}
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

/** Still so while Coba lagi loads it again, when TanStack Query has dropped its error. */
function failedToLoad({
  data,
  errorUpdateCount,
  isError,
}: {
  data: unknown;
  errorUpdateCount: number;
  isError: boolean;
}): boolean {
  return isError || (errorUpdateCount > 0 && data === undefined);
}

/** The decimals of the Currency, as a row of either queue says; with no row both figures are 0. */
function unitOf(...debts: (Debt | undefined)[]): number {
  return debts.find((debt) => debt?.minorUnit !== undefined)?.minorUnit ?? 0;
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
  unit,
  to,
}: {
  label: string;
  value: string | undefined;
  unit: number;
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
