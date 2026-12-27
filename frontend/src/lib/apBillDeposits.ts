import type { APBill, Currency, OpenVendorDeposit } from './api/client';
import { formatDate, isDate } from './dates';
import { taxDecimals } from './lineTax';
import { messages } from './messages';
import { compareAmounts, parseAmount, shareOfAmount } from './money';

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
  const amount = parseAmount(chosen.amount) ?? '0';
  const deposit = offered?.find(({ id }) => id === chosen.vendor_deposit_id);
  if (deposit !== undefined) {
    return { amount, ...depositShare(deposit, amount, currency) };
  }
  const kept = saved?.deposits.find(
    ({ vendor_deposit_id }) => vendor_deposit_id === chosen.vendor_deposit_id,
  );
  return { amount, ppn: kept?.ppn_amount ?? '0', pph23: kept?.pph23_amount ?? '0' };
}

/** Why a bill booked on `postingDate` cannot deduct the deposit, if it cannot. */
export function depositRefusal(
  deposit: OpenVendorDeposit,
  postingDate: string,
): string | undefined {
  // Unpaid whatever the date; the rest waits for a whole date.
  if (deposit.paid_on === undefined) {
    return text.depositUnpaid;
  }
  if (!isDate(postingDate)) {
    return undefined;
  }
  if (deposit.posting_date > postingDate) {
    return text.depositBookedAfter(formatDate(deposit.posting_date));
  }
  return deposit.paid_on > postingDate
    ? text.depositPaidAfter(formatDate(deposit.paid_on))
    : undefined;
}
