import { CreditCardIcon } from '@phosphor-icons/react/dist/csr/CreditCard';
import { useMe } from '../hooks/useAuth';
import type { APBill } from '../lib/api/client';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { stillPayable } from '../lib/vendorPaymentForm';
import { ButtonLink } from './ButtonLink';

/**
 * Buat Pembayaran: opens the form of a Pembayaran Vendor with this Tagihan Vendor or Uang Muka
 * Vendor filled in. Only a posted one still owed is offered it, and only to a User who may create Pembayaran Vendor.
 */
export function CreateVendorPaymentButton({
  bill,
  from,
}: {
  bill: Pick<APBill, 'settlement'>;
  /** Which document the form of the payment reads. */
  from: { ap_bill_id: string } | { vendor_deposit_id: string };
}) {
  const me = useMe();
  if (me.data === undefined || !can(me.data, 'vendor_payment.create') || !stillPayable(bill)) {
    return null;
  }
  return (
    <ButtonLink
      to="/purchasing/payments/new"
      search={from}
      primary
      icon={<CreditCardIcon aria-hidden />}
    >
      {messages.vendorPayments.createFromBill}
    </ButtonLink>
  );
}
