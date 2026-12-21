/**
 * Terbilang is spelled in Rupiah, so only an IDR document gets it (ADR 0009: the frontend
 * does not guess another currency's words or minor unit).
 */
export function spellsRupiah(document: { currency: { code: string } }): boolean {
  return document.currency.code === 'IDR';
}
