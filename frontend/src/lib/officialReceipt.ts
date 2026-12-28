import type { CustomerPayment, SalesInvoice } from './api/client';
import { isPositive } from './money';

/**
 * Whether a Kuitansi (GLOSSARY: Official Receipt) can be printed from a Faktur Penjualan: a posted
 * one, not cancelled whole by its Nota Kredit. The link and the print ask the same question.
 */
export function hasInvoiceReceipt({ total_after_credit_notes: amount }: SalesInvoice): boolean {
  return amount !== undefined && isPositive(amount);
}

/** The same of a Penerimaan Pelanggan: a posted one that received Tunai. */
export function hasPaymentReceipt({ status, cash_received }: CustomerPayment): boolean {
  return status === 'POSTED' && isPositive(cash_received);
}
