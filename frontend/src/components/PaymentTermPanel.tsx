import { Typography } from 'antd';

import type { InvoiceCustomer } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatQuantity } from '../lib/money';
import styles from './PaymentTermPanel.module.css';
import { SideSection } from './SideSection';

const text = messages.salesInvoices;

/**
 * The Termin pembayaran of the Customer chosen on a form, and the address it bills, beside the
 * form. `missing` says why there is neither: no Customer chosen, or one no longer offered.
 */
export function PaymentTermPanel({
  customer,
  missing,
}: {
  customer: InvoiceCustomer | undefined;
  missing: string;
}) {
  return (
    <SideSection title={text.termTitle}>
      {customer === undefined ? (
        <Typography.Text type="secondary">{missing}</Typography.Text>
      ) : (
        <Term customer={customer} />
      )}
    </SideSection>
  );
}

function Term({
  customer: { payment_term: term, billing_address },
}: {
  customer: InvoiceCustomer;
}) {
  const { discount_percent: percent, discount_days: days } = term;
  return (
    <>
      <div className={styles.name}>{term.name}</div>
      <div className={styles.terms}>
        <div>{text.termDue(term.net_days)}</div>
        {percent !== undefined && days !== undefined && (
          <div>{text.termDiscount(formatQuantity(percent), days)}</div>
        )}
      </div>
      <div className={styles.address}>{billing_address}</div>
    </>
  );
}
