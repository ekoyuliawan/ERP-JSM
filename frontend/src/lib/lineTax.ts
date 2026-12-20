import type { InvoiceTaxCode } from './api/client';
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
 * DPP Nilai Lain = Jumlah × numerator / denominator, PPN = DPP × rate, each rounded half-up once
 * to the currency's minor unit. Totals sum the rounded lines. The PPh 23 a Customer may withhold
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
  minorUnit: number,
): PricedLine {
  const amount = roundScaled(multiplyScaled(scaledOf(quantity), scaledOf(unitPrice)), minorUnit);
  if (rule === null) {
    return { amount: decimalOfUnits(amount, minorUnit), dpp: '0', ppn: '0', pph23: '0' };
  }
  const dpp = divideHalfUp(amount * BigInt(rule.dppNumerator), BigInt(rule.dppDenominator));
  const ppn = roundScaled(
    multiplyScaled({ units: dpp, scale: minorUnit }, scaledOf(rule.ppnRate)),
    minorUnit,
  );
  const pph23 = roundScaled(
    multiplyScaled({ units: amount, scale: minorUnit }, scaledOf(rule.pph23Rate)),
    minorUnit,
  );
  return {
    amount: decimalOfUnits(amount, minorUnit),
    dpp: decimalOfUnits(dpp, minorUnit),
    ppn: decimalOfUnits(ppn, minorUnit),
    pph23: decimalOfUnits(pph23, minorUnit),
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
  minorUnit: number,
): PricedLine | null {
  const q = parseAmount(quantity);
  const p = parseAmount(unitPrice);
  return q === null || p === null ? null : priceLine(q, p, rule, minorUnit);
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
