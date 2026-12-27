import { useMe } from '../hooks/useAuth';
import type { APBill } from '../lib/api/client';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { stillPayable } from '../lib/vendorPaymentForm';
import { ButtonLink } from './ButtonLink';

/**
 * Buat Pembayaran: opens the form of a Pembayaran Vendor with this Tagihan Vendor filled in. Only
 * a posted bill still owed is offered it, and only to a User who may create Pembayaran Vendor.
 */
export function CreateVendorPaymentButton({ bill }: { bill: APBill }) {
  const me = useMe();
  if (me.data === undefined || !can(me.data, 'vendor_payment.create') || !stillPayable(bill)) {
    return null;
  }
  return (
    <ButtonLink to="/purchasing/payments/new" search={{ ap_bill_id: bill.id }} primary>
      {messages.vendorPayments.createFromBill}
    </ButtonLink>
  );
}
