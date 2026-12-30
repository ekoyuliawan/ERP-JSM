/**
 * A term discount (Diskon pelunasan, Potongan) is filled only for the bill a payment pays off.
 * Penerimaan Pelanggan and Pembayaran Vendor share the rule here.
 */
import { compareAmounts, formatAmount, isPositive, parseAmount, subtractAmounts } from './money';

/** A line of a bill, as far as its term discount goes. */
export interface DiscountedLine {
  /** What is left of the bill, as an exact decimal. */
  outstanding: string;
  /** What the Termin gives on the date of the payment, as an exact decimal. */
  term: string;
  /** What the line pays of the bill besides the discount; null while no Tunai is typed. */
  paid: string | null;
}

/** Whether `paid` falls short of (< 0), meets (0) or passes (> 0) what `term` leaves of the bill. */
function paidAgainst(outstanding: string, term: string, paid: string) {
  return compareAmounts(paid, subtractAmounts(outstanding, term));
}

/**
 * The discount a line is expected to hold: the term discount, or "0" while its amounts do not pay
 * the bill off. A line with no Tunai typed yet is not judged.
 */
export function expectedTermDiscount({ outstanding, term, paid }: DiscountedLine): string {
  return paid !== null && paidAgainst(outstanding, term, paid) < 0 ? '0' : term;
}

/**
 * What the form puts in a line's discount once one of the amounts it turns on is left: emptied
 * when they fall short and it still holds the term discount, filled again when they meet it
 * exactly. Undefined leaves it, as it always does one the User typed (`own_discount`).
 */
export function termDiscountOnLeaving(
  { outstanding, term, paid }: DiscountedLine,
  line: { discount: string; own_discount: boolean },
  minorUnit: number,
): string | undefined {
  if (line.own_discount || !isPositive(term) || paid === null) {
    return undefined;
  }
  const against = paidAgainst(outstanding, term, paid);
  if (against < 0) {
    const holdsTerm =
      line.discount !== '' && compareAmounts(parseAmount(line.discount) ?? '0', term) === 0;
    return holdsTerm ? '' : undefined;
  }
  return against === 0 && line.discount === '' ? formatAmount(term, minorUnit) : undefined;
}
