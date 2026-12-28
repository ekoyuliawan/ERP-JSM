import type { Currency } from './api/client';
import { formatDate, isDate } from './dates';
import { previewLine, taxDecimals } from './lineTax';
import {
  compareAmounts,
  formatAmount,
  parseAmount,
  shareOfAmount,
  subtractAmounts,
  sumAmounts,
} from './money';

// How a Tagihan Vendor or a Faktur Penjualan deducts a Uang Muka, previewed the way the server
// decides it.

/** What a Uang Muka offered to a form holds: what it is worth and what is left of it. */
export interface DeductibleDeposit {
  id: string;
  number: string;
  amount: string;
  ppn_amount: string;
  pph23_amount: string;
  remaining: string;
  remaining_ppn: string;
  remaining_pph23: string;
}

/**
 * The PPN and PPh 23 that taking `amount` of the deposit takes with it: in proportion, rounded to
 * whole rupiah and never more than is left, the last deduction taking all that is left.
 */
export function depositShare(deposit: DeductibleDeposit, amount: string, currency: Currency) {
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
 * What a deposit chosen on a form takes: the amount typed and its PPN and PPh 23. One no longer
 * offered keeps the figures `kept` the document was saved with.
 */
export function takenShare(
  typed: string,
  offered: DeductibleDeposit | undefined,
  kept: { ppn_amount: string; pph23_amount: string } | undefined,
  currency: Currency,
) {
  const amount = parseAmount(typed) ?? '0';
  if (offered !== undefined) {
    return { amount, ...depositShare(offered, amount, currency) };
  }
  return { amount, ppn: kept?.ppn_amount ?? '0', pph23: kept?.pph23_amount ?? '0' };
}

/**
 * Why a document dated `documentDate` cannot deduct a deposit dated `depositDate` and received or
 * paid in full on `paidOn`, if it cannot.
 */
export function depositRefusalOf(
  depositDate: string,
  paidOn: string | undefined,
  documentDate: string,
  text: {
    depositUnpaid: string;
    depositBookedAfter: (date: string) => string;
    depositPaidAfter: (date: string) => string;
  },
): string | undefined {
  // Unpaid whatever the date; the rest waits for a whole date.
  if (paidOn === undefined) {
    return text.depositUnpaid;
  }
  if (!isDate(documentDate)) {
    return undefined;
  }
  if (depositDate > documentDate) {
    return text.depositBookedAfter(formatDate(depositDate));
  }
  return paidOn > documentDate ? text.depositPaidAfter(formatDate(paidOn)) : undefined;
}

/**
 * What a form proposes to take of a deposit: what is left of it, or less when the lines still to be
 * covered are worth less. As typed (id-ID).
 */
export function proposedDeduction(
  remaining: string,
  lines: readonly { quantity: string; unit_price: string }[],
  chosen: readonly { amount: string }[],
  currency: Currency,
): string {
  const worth = sumAmounts(
    lines.map((line) => previewLine(line.quantity, line.unit_price, null, currency)?.amount ?? '0'),
  );
  const left = subtractAmounts(
    worth,
    sumAmounts(chosen.map(({ amount }) => parseAmount(amount) ?? '0')),
  );
  const amount =
    compareAmounts(left, '0') > 0 && compareAmounts(left, remaining) < 0 ? left : remaining;
  return formatAmount(amount, currency.minor_unit);
}

/**
 * The deposits offered, each with its place among those chosen (-1 while it is not), followed by
 * the chosen ones no longer offered, named by `savedNumber`.
 */
export function depositRows<Offered extends { id: string; number: string }>(
  offered: readonly Offered[],
  chosenIds: readonly string[],
  savedNumber: (id: string) => string | undefined,
): { id: string; number: string; chosen: number; open: Offered | undefined }[] {
  const gone = chosenIds
    .filter((id) => offered.every((deposit) => deposit.id !== id))
    .map((id) => ({
      id,
      number: savedNumber(id) ?? id,
      chosen: chosenIds.indexOf(id),
      open: undefined,
    }));
  return [
    ...offered.map((open) => ({
      id: open.id,
      number: open.number,
      chosen: chosenIds.indexOf(open.id),
      open,
    })),
    ...gone,
  ];
}
