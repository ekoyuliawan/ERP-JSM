import { HandCoinsIcon } from '@phosphor-icons/react/dist/csr/HandCoins';
import { useMe } from '../hooks/useAuth';
import type { CustomerDeposit, SalesInvoice } from '../lib/api/client';
import { stillOwed } from '../lib/customerPaymentForm';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { ButtonLink } from './ButtonLink';

/** The bill a Penerimaan is opened from: a Faktur Penjualan or a Uang Muka Pelanggan. */
type Bill = { invoice: SalesInvoice } | { deposit: CustomerDeposit };

/**
 * Buat Penerimaan: opens the form of a Penerimaan Pelanggan with this bill filled in. Only a posted
 * one still owed is offered it, and only to a User who may create Penerimaan.
 */
export function CreateReceiptButton(bill: Bill) {
  const me = useMe();
  const document = 'invoice' in bill ? bill.invoice : bill.deposit;
  if (me.data === undefined || !can(me.data, 'customer_payment.create') || !stillOwed(document)) {
    return null;
  }
  return (
    <ButtonLink
      to="/sales/customer-payments/new"
      search={
        'invoice' in bill
          ? { sales_invoice_id: bill.invoice.id }
          : { customer_deposit_id: bill.deposit.id }
      }
      primary
      icon={<HandCoinsIcon aria-hidden />}
    >
      {messages.customerPayments.createFromInvoice}
    </ButtonLink>
  );
}
