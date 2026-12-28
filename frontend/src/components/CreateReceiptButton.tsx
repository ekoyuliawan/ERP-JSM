import { HandCoinsIcon } from '@phosphor-icons/react/dist/csr/HandCoins';
import { useMe } from '../hooks/useAuth';
import type { SalesInvoice } from '../lib/api/client';
import { stillOwed } from '../lib/customerPaymentForm';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { ButtonLink } from './ButtonLink';

/**
 * Buat Penerimaan: opens the form of a Penerimaan Pelanggan with this Faktur Penjualan filled in.
 * Only a posted invoice still owed is offered it, and only to a User who may create Penerimaan.
 */
export function CreateReceiptButton({ invoice }: { invoice: SalesInvoice }) {
  const me = useMe();
  if (me.data === undefined || !can(me.data, 'customer_payment.create') || !stillOwed(invoice)) {
    return null;
  }
  return (
    <ButtonLink
      to="/sales/customer-payments/new"
      search={{ sales_invoice_id: invoice.id }}
      primary
      icon={<HandCoinsIcon aria-hidden />}
    >
      {messages.customerPayments.createFromInvoice}
    </ButtonLink>
  );
}
