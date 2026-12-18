import type { SalesInvoice } from './api/client';

/**
 * Terbilang is spelled in Rupiah, so only an IDR invoice gets it (ADR 0009: the frontend
 * does not guess another currency's words or minor unit).
 */
export function spellsRupiah(invoice: SalesInvoice): boolean {
  return invoice.currency.code === 'IDR';
}
