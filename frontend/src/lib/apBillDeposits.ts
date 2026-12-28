import type { APBill, Currency, OpenVendorDeposit } from './api/client';
import { depositRefusalOf, takenShare } from './depositDeduction';
import { messages } from './messages';

/**
 * What a deposit chosen on the form takes: the amount typed and its PPN and PPh 23. One no longer
 * offered keeps the figures the bill was saved with.
 */
export function chosenShare(
  chosen: { vendor_deposit_id: string; amount: string },
  offered: readonly OpenVendorDeposit[] | undefined,
  saved: APBill | undefined,
  currency: Currency,
) {
  return takenShare(
    chosen.amount,
    offered?.find(({ id }) => id === chosen.vendor_deposit_id),
    saved?.deposits.find(({ vendor_deposit_id }) => vendor_deposit_id === chosen.vendor_deposit_id),
    currency,
  );
}

/** Why a bill booked on `postingDate` cannot deduct the deposit, if it cannot. */
export function depositRefusal(deposit: OpenVendorDeposit, postingDate: string) {
  return depositRefusalOf(deposit.posting_date, deposit.paid_on, postingDate, messages.apBills);
}
