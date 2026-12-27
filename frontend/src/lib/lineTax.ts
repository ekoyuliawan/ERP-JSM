import type { Currency, InvoiceTaxCode } from './api/client';
import {
  decimalOfUnits,
  divideHalfUp,
  multiplyScaled,
  parseAmount,
  roundScaled,
  scaledOf,
  sumAmounts,
} from './money';

/**
 * The price of a document line, worked out the way the server does (finance PriceLines,
 * ADR 0011) so a form shows the numbers that will be saved: Jumlah = quantity × unit price,
 * rounded to the currency's minor unit, DPP Nilai Lain = Jumlah × numerator / denominator and
 * PPN = DPP × rate, each rounded half-up once to taxDecimals. Totals sum the rounded lines. The PPh 23 a Customer may withhold
 * is estimated on Jumlah alone (never on DPP or PPN) and rounded per line too. api/tax-vectors.json
 * holds the worked examples both sides are tested against.
 */

export interface TaxRule {
  dppNumerator: number;
  dppDenominator: number;
  /** A decimal fraction, as the API sends it: "0.12" for 12%. */
  ppnRate: string;
  /** A decimal fraction, "0.02" for 2%; "0" for a Kode Pajak without PPh 23. */
  pph23Rate: string;
}

/** The rule of a Tax Code as the API sends it, in the form priceLine prices with. */
export function taxRuleOf(taxCode: InvoiceTaxCode): TaxRule {
  return {
    dppNumerator: taxCode.dpp_numerator,
    dppDenominator: taxCode.dpp_denominator,
    ppnRate: taxCode.ppn_rate,
    pph23Rate: taxCode.pph23_rate,
  };
}

/**
 * The rule as it withholds from one payee, as the server's TaxRule.ForPayee: a payee without NPWP
 * is withheld PPh 23 at twice the rate.
 */
export function forPayee(rule: TaxRule, hasNpwp: boolean): TaxRule {
  if (hasNpwp) {
    return rule;
  }
  const rate = scaledOf(rule.pph23Rate);
  return { ...rule, pph23Rate: decimalOfUnits(rate.units * 2n, rate.scale) };
}

/**
 * How many decimals DPP Nilai Lain, PPN and PPh 23 hold, as the server's Currency.TaxDecimals: none
 * in rupiah, which Faktur Pajak and Bukti Potong round to whole rupiah, and the minor unit in any
 * other currency (ADR 0022).
 */
export function taxDecimals(currency: Currency): number {
  return currency.code === 'IDR' ? 0 : currency.minor_unit;
}

export interface PricedLine {
  amount: string;
  dpp: string;
  ppn: string;
  /** The estimate, not part of what the document owes. */
  pph23: string;
}

export interface DocumentTotals {
  subtotal: string;
  totalDpp: string;
  totalPpn: string;
  total: string;
  /** Σ pph23 of the lines; not in total. */
  estimatedPph23: string;
}

/** The amounts of a line from canonical decimals ("2.5"), with no Tax Code when rule is null. */
export function priceLine(
  quantity: string,
  unitPrice: string,
  rule: TaxRule | null,
  currency: Currency,
): PricedLine {
  const minorUnit = currency.minor_unit;
  const decimals = taxDecimals(currency);
  const amount = roundScaled(multiplyScaled(scaledOf(quantity), scaledOf(unitPrice)), minorUnit);
  if (rule === null) {
    return { amount: decimalOfUnits(amount, minorUnit), dpp: '0', ppn: '0', pph23: '0' };
  }
  // Amount × numerator / denominator, in units of the tax, divided once.
  const dpp = divideHalfUp(
    amount * BigInt(rule.dppNumerator) * 10n ** BigInt(decimals),
    BigInt(rule.dppDenominator) * 10n ** BigInt(minorUnit),
  );
  const ppn = roundScaled(
    multiplyScaled({ units: dpp, scale: decimals }, scaledOf(rule.ppnRate)),
    decimals,
  );
  const pph23 = roundScaled(
    multiplyScaled({ units: amount, scale: minorUnit }, scaledOf(rule.pph23Rate)),
    decimals,
  );
  return {
    amount: decimalOfUnits(amount, minorUnit),
    dpp: decimalOfUnits(dpp, decimals),
    ppn: decimalOfUnits(ppn, decimals),
    pph23: decimalOfUnits(pph23, decimals),
  };
}

/**
 * priceLine of what the User typed (id-ID: "1.500.000,50"); null while the quantity or unit
 * price is not a number yet.
 */
export function previewLine(
  quantity: string,
  unitPrice: string,
  rule: TaxRule | null,
  currency: Currency,
): PricedLine | null {
  const q = parseAmount(quantity);
  const p = parseAmount(unitPrice);
  return q === null || p === null ? null : priceLine(q, p, rule, currency);
}

/** Σ of the lines worked out so far; a line still being typed (null) counts as nothing. */
export function documentTotals(lines: readonly (PricedLine | null)[]): DocumentTotals {
  const known = lines.filter((line) => line !== null);
  const subtotal = sumAmounts(known.map((line) => line.amount));
  const totalPpn = sumAmounts(known.map((line) => line.ppn));
  return {
    subtotal,
    totalDpp: sumAmounts(known.map((line) => line.dpp)),
    totalPpn,
    total: sumAmounts([subtotal, totalPpn]),
    estimatedPph23: sumAmounts(known.map((line) => line.pph23)),
  };
}
