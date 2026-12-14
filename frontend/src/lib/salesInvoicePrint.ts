import type { SalesInvoice } from './api/client';

/** Only a posted invoice has an official number to print; a voided one prints marked. */
export function isPrintable(invoice: SalesInvoice): boolean {
  return invoice.status === 'POSTED' || invoice.status === 'VOIDED';
}

/**
 * Terbilang is spelled in Rupiah, so only an IDR invoice gets it (ADR 0009: the frontend
 * does not guess another currency's words or minor unit).
 */
export function spellsRupiah(invoice: SalesInvoice): boolean {
  return invoice.currency.code === 'IDR';
}
