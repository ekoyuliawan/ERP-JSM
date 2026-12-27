import { Alert, theme } from 'antd';

import { useOpenDeposits } from '../hooks/useAPBills';
import { depositRefusal } from '../lib/apBillDeposits';
import type { APBill } from '../lib/api/client';
import { messages } from '../lib/messages';

/**
 * Before a Draf is submitted: its Vendor still has a Uang Muka this bill could deduct and does
 * not. Nothing once it deducts one, or past Draf.
 */
export function UndeductedDeposits({ bill }: { bill: APBill }) {
  const { token } = theme.useToken();
  const asks = bill.status === 'DRAFT' && bill.deposits.length === 0;
  const { data } = useOpenDeposits(asks ? bill.vendor.id : '');
  const found = data?.some((deposit) => depositRefusal(deposit, bill.posting_date) === undefined);
  if (!asks || found !== true) {
    return null;
  }
  return (
    <Alert
      type="warning"
      showIcon
      style={{ marginBottom: token.marginMD }}
      title={messages.apBills.depositsUndeducted}
    />
  );
}
