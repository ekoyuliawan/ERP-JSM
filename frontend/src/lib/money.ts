/**
 * Amounts stay exact decimal strings ("1500000.5"), as the API sends them, and are never
 * held in a float (coding-standards.md). Sums run on bigint counts of 10^-4, the precision
 * of Decimal4.
 */
const scale = 4;
const one = 10n ** BigInt(scale);

function toUnits(amount: string): bigint {
  const negative = amount.startsWith('-');
  const units = roundScaled(scaledOf(negative ? amount.slice(1) : amount), scale);
  return negative ? -units : units;
}

function fromUnits(units: bigint): string {
  return units < 0n ? `-${decimalOfUnits(-units, scale)}` : decimalOfUnits(units, scale);
}

/**
 * A non-negative decimal as an integer count of 10^-scale, for arithmetic that must keep every
 * digit until it rounds, as the server's shopspring/decimal does: "12.5" is 125 at scale 1.
 */
export interface Scaled {
  units: bigint;
  scale: number;
}

/** A canonical non-negative decimal string ("1500000.5") as Scaled. */
export function scaledOf(decimal: string): Scaled {
  const [whole = '0', fraction = ''] = decimal.split('.');
  return { units: BigInt(`${whole}${fraction}`), scale: fraction.length };
}

/** a × b, exactly. */
export function multiplyScaled(a: Scaled, b: Scaled): Scaled {
  return { units: a.units * b.units, scale: a.scale + b.scale };
}

/** n / d rounded half-up, for n ≥ 0 and d > 0. */
export function divideHalfUp(n: bigint, d: bigint): bigint {
  return (2n * n + d) / (2n * d);
}

/** value rounded half-up to places decimals, as a count of 10^-places. */
export function roundScaled(value: Scaled, places: number): bigint {
  const shift = value.scale - places;
  return shift <= 0
    ? value.units * 10n ** BigInt(-shift)
    : divideHalfUp(value.units, 10n ** BigInt(shift));
}

/** A count of 10^-places as a canonical decimal string, without trailing zeros. */
export function decimalOfUnits(units: bigint, places: number): string {
  if (places === 0) {
    return units.toString();
  }
  const digits = units.toString().padStart(places + 1, '0');
  const whole = digits.slice(0, -places);
  const fraction = digits.slice(-places).replace(/0+$/, '');
  return fraction === '' ? whole : `${whole}.${fraction}`;
}

/** total × part / whole rounded half-up to `places` decimals, as the server shares a tax. */
export function shareOfAmount(total: string, part: string, whole: string, places: number): string {
  return decimalOfUnits(
    divideHalfUp(toUnits(total) * toUnits(part) * 10n ** BigInt(places), toUnits(whole) * one),
    places,
  );
}

export function sumAmounts(amounts: readonly string[]): string {
  return fromUnits(amounts.reduce((total, amount) => total + toUnits(amount), 0n));
}

/** a - b, exactly. */
export function subtractAmounts(a: string, b: string): string {
  return fromUnits(toUnits(a) - toUnits(b));
}

/** How many decimals an amount really has: "10.50" has 1. */
export function decimalPlaces(amount: string): number {
  return (amount.split('.')[1] ?? '').replace(/0+$/, '').length;
}

/** -1, 0 or 1 as a is less than, equal to or more than b. */
export function compareAmounts(a: string, b: string): -1 | 0 | 1 {
  const difference = toUnits(a) - toUnits(b);
  if (difference === 0n) {
    return 0;
  }
  return difference < 0n ? -1 : 1;
}

/** How many whole percent of `whole` `part` is, rounded half-up, but 100 only once it is all of it. */
export function wholePercentOf(part: string, whole: string): number {
  const units = toUnits(part);
  const all = toUnits(whole);
  // Below one percent is 0, which reads as "less than 1%" rather than being rounded up to it.
  const percent = units * 100n < all ? 0n : (units * 200n + all) / (all * 2n);
  return Number(percent >= 100n && units < all ? 99n : percent);
}

/**
 * part as a percentage of base, rounded half-up to one decimal, with the sign of part: "22,3%", and
 * with `signed` a "+" too. Null without a base, which has no percentage of it.
 */
export function formatPercentOf(part: string, base: string, signed = false): string | null {
  const units = toUnits(part);
  const all = toUnits(base);
  if (all === 0n) {
    return null;
  }
  const magnitude = (amount: bigint) => (amount < 0n ? -amount : amount);
  const tenths = divideHalfUp(magnitude(units) * 1000n, magnitude(all));
  const sign = tenths === 0n ? '' : units < 0n ? '−' : signed ? '+' : '';
  return `${sign}${groups.format(tenths / 10n)},${String(tenths % 10n)}%`;
}

export function isPositive(amount: string): boolean {
  return toUnits(amount) > 0n;
}

const groups = new Intl.NumberFormat('id-ID');

/** formatAmount of a positive amount; "" for none, as an optional field is left empty. */
export function optionalAmount(amount: string, minorUnit: number): string {
  return isPositive(amount) ? formatAmount(amount, minorUnit) : '';
}

/** "1.500.000,50": id-ID grouping with at least the currency's minorUnit decimals. */
export function formatAmount(amount: string, minorUnit: number): string {
  const units = toUnits(amount);
  const abs = units < 0n ? -units : units;
  const digits = (abs % one).toString().padStart(scale, '0');
  const fraction = digits.slice(0, Math.max(minorUnit, decimalPlaces(fromUnits(abs))));
  const sign = units < 0n ? '-' : '';
  return `${sign}${groups.format(abs / one)}${fraction === '' ? '' : `,${fraction}`}`;
}

/** A quantity in id-ID form with only the decimals it has: "2,5", "1". */
export function formatQuantity(quantity: string): string {
  return formatAmount(quantity, 0);
}

// Whole part grouped by "." in threes, or not grouped at all; decimals after ",".
const typedAmount = /^(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/;

/**
 * Reads an amount typed the id-ID way ("1.500.000,50" or "1500000,5") as a canonical
 * decimal string ("1500000.5", as the API writes it), or null when the text is not such
 * an amount.
 */
export function parseAmount(text: string): string | null {
  const trimmed = text.trim();
  if (!typedAmount.test(trimmed)) {
    return null;
  }
  const [whole = '', fraction = ''] = trimmed.split(',');
  const digits = BigInt(whole.replaceAll('.', '')).toString();
  const decimals = fraction.replace(/0+$/, '');
  return decimals === '' ? digits : `${digits}.${decimals}`;
}

/** formatAmount, with a negative amount in parentheses as financial statements show it. */
export function formatStatementAmount(amount: string, minorUnit: number): string {
  const formatted = formatAmount(amount, minorUnit);
  return formatted.startsWith('-') ? `(${formatted.slice(1)})` : formatted;
}

/** A formatted amount as its whole part and its sen with the comma, empty when it has none. */
export function amountParts(formatted: string): { whole: string; fraction: string } {
  const comma = formatted.lastIndexOf(',');
  return comma === -1
    ? { whole: formatted, fraction: '' }
    : { whole: formatted.slice(0, comma), fraction: formatted.slice(comma) };
}

/** An amount of a document that may not have it, such as a line of a Draf saved incomplete: "–". */
export function shownAmount(amount: string | undefined, minorUnit: number): string {
  return amount === undefined ? '–' : formatAmount(amount, minorUnit);
}
