import { Alert, theme } from 'antd';

import { useOpenDeposits } from '../hooks/useAPBills';
import { useOpenCustomerDeposits } from '../hooks/useSalesInvoices';
import { depositRefusal } from '../lib/apBillDeposits';
import type { APBill, SalesInvoice } from '../lib/api/client';
import { messages } from '../lib/messages';
import { customerDepositRefusal } from '../lib/salesInvoiceDeposits';

/**
 * Before a Draf is submitted: its Vendor still has a Uang Muka this bill could deduct and does
 * not. Nothing once it deducts one, or past Draf.
 */
export function UndeductedDeposits({ bill }: { bill: APBill }) {
  const asks = bill.status === 'DRAFT' && bill.deposits.length === 0;
  const { data } = useOpenDeposits(asks ? bill.vendor.id : '');
  const found = data?.some((deposit) => depositRefusal(deposit, bill.posting_date) === undefined);
  return asks && found === true && <Warning title={messages.apBills.depositsUndeducted} />;
}

/** The same of a Faktur Penjualan and its Pelanggan. */
export function UndeductedCustomerDeposits({ invoice }: { invoice: SalesInvoice }) {
  const asks = invoice.status === 'DRAFT' && invoice.deposits.length === 0;
  const { data } = useOpenCustomerDeposits(asks ? invoice.customer.id : '');
  const found = data?.some(
    (deposit) => customerDepositRefusal(deposit, invoice.invoice_date) === undefined,
  );
  return asks && found === true && <Warning title={messages.salesInvoices.depositsUndeducted} />;
}

function Warning({ title }: { title: string }) {
  const { token } = theme.useToken();
  return <Alert type="warning" showIcon style={{ marginBottom: token.marginMD }} title={title} />;
}
