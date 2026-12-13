/**
 * Tax rates travel as decimal fractions ("0.12") but Users read and type them as percents
 * ("12", "11,5"), the way tax rules are written. Both conversions move the decimal point
 * two places in the string, never through a float (coding-standards.md).
 */

// A percent typed the id-ID way: whole number below 100 with up to 4 decimals after ",".
const typedPercent = /^\d{1,2}(,\d{1,4})?$/;

function trimZeros(whole: string, fraction: string): string {
  const w = whole.replace(/^0+(?=\d)/, '');
  const f = fraction.replace(/0+$/, '');
  return f === '' ? w : `${w}.${f}`;
}

/** "12" → "0.12", "11,5" → "0.115"; null when the text is not a percent below 100. */
export function rateOfPercent(text: string): string | null {
  const trimmed = text.trim();
  if (!typedPercent.test(trimmed)) {
    return null;
  }
  const [whole = '0', fraction = ''] = trimmed.split(',');
  const padded = whole.padStart(2, '0');
  return trimZeros('0', `${padded}${fraction}`);
}

/** "0.120000" → "12", "0.115" → "11,5": the percent a User reads. */
export function percentOfRate(rate: string): string {
  const [whole = '0', fraction = ''] = rate.split('.');
  const digits = fraction.padEnd(2, '0');
  return trimZeros(`${whole}${digits.slice(0, 2)}`, digits.slice(2)).replace('.', ',');
}
