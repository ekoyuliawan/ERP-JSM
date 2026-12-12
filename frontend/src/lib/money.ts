/**
 * Amounts stay exact decimal strings ("1500000.5"), as the API sends them, and are never
 * held in a float (coding-standards.md). Sums run on bigint counts of 10^-4, the precision
 * of Decimal4.
 */
const scale = 4;
const one = 10n ** BigInt(scale);

function toUnits(amount: string): bigint {
  const negative = amount.startsWith('-');
  const [whole = '0', fraction = ''] = (negative ? amount.slice(1) : amount).split('.');
  const units = BigInt(whole) * one + BigInt(fraction.padEnd(scale, '0').slice(0, scale));
  return negative ? -units : units;
}

function fromUnits(units: bigint): string {
  const sign = units < 0n ? '-' : '';
  const abs = units < 0n ? -units : units;
  const fraction = (abs % one).toString().padStart(scale, '0').replace(/0+$/, '');
  return `${sign}${(abs / one).toString()}${fraction === '' ? '' : `.${fraction}`}`;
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

export function isPositive(amount: string): boolean {
  return toUnits(amount) > 0n;
}

const groups = new Intl.NumberFormat('id-ID');

/** "1.500.000,50": id-ID grouping with at least the currency's minorUnit decimals. */
export function formatAmount(amount: string, minorUnit: number): string {
  const units = toUnits(amount);
  const abs = units < 0n ? -units : units;
  const digits = (abs % one).toString().padStart(scale, '0');
  const fraction = digits.slice(0, Math.max(minorUnit, decimalPlaces(fromUnits(abs))));
  const sign = units < 0n ? '-' : '';
  return `${sign}${groups.format(abs / one)}${fraction === '' ? '' : `,${fraction}`}`;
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
