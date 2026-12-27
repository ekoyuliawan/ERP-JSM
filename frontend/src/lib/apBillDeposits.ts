import type { Currency, OpenVendorDeposit } from './api/client';
import { formatDate, isDate } from './dates';
import { taxDecimals } from './lineTax';
import { messages } from './messages';
import { compareAmounts, shareOfAmount } from './money';

// How a Tagihan Vendor deducts a Uang Muka Vendor, previewed the way the server decides it.

const text = messages.apBills;

/**
 * The PPN and PPh 23 that taking `amount` of the deposit takes with it: in proportion, rounded to
 * whole rupiah and never more than is left, the last deduction taking all that is left.
 */
export function depositShare(deposit: OpenVendorDeposit, amount: string, currency: Currency) {
  const last = compareAmounts(amount, deposit.remaining) >= 0;
  const share = (total: string, left: string) => {
    if (last) {
      return left;
    }
    const part = shareOfAmount(total, amount, deposit.amount, taxDecimals(currency));
    return compareAmounts(part, left) > 0 ? left : part;
  };
  return {
    ppn: share(deposit.ppn_amount, deposit.remaining_ppn),
    pph23: share(deposit.pph23_amount, deposit.remaining_pph23),
  };
}

/** Why a bill booked on `postingDate` cannot deduct the deposit, if it cannot. */
export function depositRefusal(
  deposit: OpenVendorDeposit,
  postingDate: string,
): string | undefined {
  if (!isDate(postingDate)) {
    return undefined;
  }
  if (deposit.posting_date > postingDate) {
    return text.depositBookedAfter(formatDate(deposit.posting_date));
  }
  if (deposit.paid_on === undefined) {
    return text.depositUnpaid;
  }
  return deposit.paid_on > postingDate
    ? text.depositPaidAfter(formatDate(deposit.paid_on))
    : undefined;
}
