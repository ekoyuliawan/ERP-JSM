import { parseAmount, sumAmounts } from './money';

/**
 * The preview of a Sales Invoice, worked out the way the server does (finance TaxRule.Apply,
 * ADR 0011) so the form shows the numbers that will be saved: Jumlah = quantity × unit price,
 * DPP Nilai Lain = Jumlah × numerator / denominator, PPN = DPP × rate, each rounded half-up once
 * to the currency's minor unit. Everything runs on bigint, never a float (coding-standards.md).
 */

export interface TaxRule {
  dppNumerator: number;
  dppDenominator: number;
  /** A decimal fraction, as the API sends it: "0.12" for 12%. */
  ppnRate: string;
}

export interface LinePreview {
  amount: string;
  dpp: string;
  ppn: string;
}

export interface InvoiceTotals {
  subtotal: string;
  totalDpp: string;
  totalPpn: string;
  total: string;
}

/** A non-negative decimal as an integer count of 10^-scale. */
interface Scaled {
  units: bigint;
  scale: number;
}

function scaled(decimal: string): Scaled {
  const [whole = '0', fraction = ''] = decimal.split('.');
  return { units: BigInt(`${whole}${fraction}`), scale: fraction.length };
}

/** n / d rounded half-up, for n ≥ 0 and d > 0. */
function divideHalfUp(n: bigint, d: bigint): bigint {
  return (2n * n + d) / (2n * d);
}

/** units at scale, rounded half-up to minorUnit decimals. */
function roundTo(value: Scaled, minorUnit: number): bigint {
  const shift = value.scale - minorUnit;
  return shift <= 0
    ? value.units * 10n ** BigInt(-shift)
    : divideHalfUp(value.units, 10n ** BigInt(shift));
}

function decimalOf(units: bigint, minorUnit: number): string {
  if (minorUnit === 0) {
    return units.toString();
  }
  const digits = units.toString().padStart(minorUnit + 1, '0');
  const whole = digits.slice(0, -minorUnit);
  const fraction = digits.slice(-minorUnit).replace(/0+$/, '');
  return fraction === '' ? whole : `${whole}.${fraction}`;
}

/**
 * The amounts of a line from what the User typed (id-ID: "1.500.000,50"), with no Tax Code
 * when rule is null; null while the quantity or unit price is not a number yet.
 */
export function linePreview(
  quantity: string,
  unitPrice: string,
  rule: TaxRule | null,
  minorUnit: number,
): LinePreview | null {
  const q = parseAmount(quantity);
  const p = parseAmount(unitPrice);
  if (q === null || p === null) {
    return null;
  }
  const qs = scaled(q);
  const ps = scaled(p);
  const amount = roundTo({ units: qs.units * ps.units, scale: qs.scale + ps.scale }, minorUnit);
  if (rule === null) {
    return { amount: decimalOf(amount, minorUnit), dpp: '0', ppn: '0' };
  }
  const dpp = divideHalfUp(amount * BigInt(rule.dppNumerator), BigInt(rule.dppDenominator));
  const rate = scaled(rule.ppnRate);
  const ppn = roundTo({ units: dpp * rate.units, scale: minorUnit + rate.scale }, minorUnit);
  return {
    amount: decimalOf(amount, minorUnit),
    dpp: decimalOf(dpp, minorUnit),
    ppn: decimalOf(ppn, minorUnit),
  };
}

/** Σ of the lines worked out so far; a line still being typed (null) counts as nothing. */
export function invoiceTotals(lines: readonly (LinePreview | null)[]): InvoiceTotals {
  const known = lines.filter((line) => line !== null);
  const subtotal = sumAmounts(known.map((line) => line.amount));
  const totalPpn = sumAmounts(known.map((line) => line.ppn));
  return {
    subtotal,
    totalDpp: sumAmounts(known.map((line) => line.dpp)),
    totalPpn,
    total: sumAmounts([subtotal, totalPpn]),
  };
}
