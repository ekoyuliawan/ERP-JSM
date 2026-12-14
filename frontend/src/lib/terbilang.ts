const units = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan'];

const thousand = 1000n;
const million = 1000000n;
const billion = 1000000000n;
const trillion = 1000000000000n;

/** A whole amount of rupiah, written in words as on a cheque; empty for zero. */
function words(n: bigint): string {
  if (n === 0n) {
    return '';
  }
  if (n < 10n) {
    return units[Number(n)] ?? '';
  }
  if (n === 10n) {
    return 'sepuluh';
  }
  if (n === 11n) {
    return 'sebelas';
  }
  if (n < 20n) {
    return `${words(n - 10n)} belas`;
  }
  if (n < 100n) {
    return joined(`${words(n / 10n)} puluh`, n % 10n);
  }
  if (n < 200n) {
    return joined('seratus', n - 100n);
  }
  if (n < thousand) {
    return joined(`${words(n / 100n)} ratus`, n % 100n);
  }
  if (n < 2n * thousand) {
    return joined('seribu', n - thousand);
  }
  if (n < million) {
    return joined(`${words(n / thousand)} ribu`, n % thousand);
  }
  if (n < billion) {
    return joined(`${words(n / million)} juta`, n % million);
  }
  if (n < trillion) {
    return joined(`${words(n / billion)} miliar`, n % billion);
  }
  // Beyond a trillion the count of trillions is itself spelled out: "sembilan ribu triliun".
  return joined(`${words(n / trillion)} triliun`, n % trillion);
}

function joined(head: string, rest: bigint): string {
  return rest === 0n ? head : `${head} ${words(rest)}`;
}

const decimalAmount = /^(\d+)(?:\.(\d+))?$/;

/**
 * Terbilang: a non-negative decimal amount of rupiah, as the API sends it (never a float),
 * written out for a printed invoice, e.g. "13320000.00" → "Tiga belas juta tiga ratus dua
 * puluh ribu rupiah". Sen are added when not zero: "… rupiah dan lima puluh sen". It throws
 * on anything else, including an amount finer than a sen.
 */
export function terbilangRupiah(amount: string): string {
  const match = decimalAmount.exec(amount);
  if (match === null) {
    throw new Error(`terbilang: ${amount} is not a decimal amount`);
  }
  const [, whole = '', fraction = ''] = match;
  const sen = fraction.replace(/0+$/, '');
  if (sen.length > 2) {
    throw new Error(`terbilang: ${amount} is finer than a sen`);
  }
  const rupiah = words(BigInt(whole)) || 'nol';
  const senWords = words(BigInt(sen.padEnd(2, '0')));
  const spelled = senWords === '' ? `${rupiah} rupiah` : `${rupiah} rupiah dan ${senWords} sen`;
  return spelled.charAt(0).toUpperCase() + spelled.slice(1);
}
