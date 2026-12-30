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

/** The term discounts listed to each form, by bill: a date past the Termin lists them as 0. */
const listedTerms = new WeakMap<object, Map<string, string>>();

/** Keeps the term discounts of a list shown to `form`, for `notedTerm` once the date moves on. */
export function noteTerms(
  form: object,
  listed: readonly { id: string; discount: string }[] | undefined,
): void {
  const noted = listedTerms.get(form) ?? new Map<string, string>();
  for (const { id, discount } of listed ?? []) {
    if (isPositive(discount)) {
      noted.set(id, discount);
    }
  }
  listedTerms.set(form, noted);
}

/** The term discount last listed to `form` for a bill, "0" if it never gave one. */
export function notedTerm(form: object, id: string): string {
  return listedTerms.get(form)?.get(id) ?? '0';
}

/** The discount the form may have filled: the Termin's, or past its days the one it gave before. */
export function givenTerm(term: string, noted: string): string {
  return isPositive(term) ? term : noted;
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
 * when they fall short and it still holds what the Termin gave (`noted` once the date is past it),
 * filled again when they meet it exactly while the Termin still gives it. Undefined leaves it, as
 * it always does one the User typed (`own_discount`).
 */
export function termDiscountOnLeaving(
  { outstanding, term, paid }: DiscountedLine,
  noted: string,
  line: { discount: string; own_discount: boolean },
  minorUnit: number,
): string | undefined {
  const given = givenTerm(term, noted);
  if (line.own_discount || !isPositive(given) || paid === null) {
    return undefined;
  }
  const against = paidAgainst(outstanding, given, paid);
  if (against < 0) {
    const holdsIt =
      line.discount !== '' && compareAmounts(parseAmount(line.discount) ?? '0', given) === 0;
    return holdsIt ? '' : undefined;
  }
  return against === 0 && isPositive(term) && line.discount === ''
    ? formatAmount(term, minorUnit)
    : undefined;
}
