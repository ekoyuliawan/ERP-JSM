import type { CustomerPayment, SalesInvoice } from './api/client';
import { messages } from './messages';
import { isPositive, subtractAmounts, sumAmounts } from './money';
import { servicePeriodText } from './servicePeriod';

/**
 * Whether a Kuitansi (GLOSSARY: Official Receipt) can be printed from a Faktur Penjualan: a posted
 * one, not cancelled whole by its Nota Kredit. The link and the print ask the same question.
 */
export function hasInvoiceReceipt({ total_after_credit_notes: amount }: SalesInvoice): boolean {
  return amount !== undefined && isPositive(amount);
}

/**
 * What the Kuitansi of a Faktur Penjualan numbered `number` says it pays for: its Hal, or without
 * one the first line's Deskripsi, and its Periode jasa.
 */
export function invoiceReceiptPurpose(invoice: SalesInvoice, number: string): string {
  const text = messages.officialReceipt;
  const { subject, lines } = invoice;
  const what =
    subject === undefined
      ? text.invoicePurpose(number, lines[0]?.description ?? '', lines.length > 1)
      : text.invoiceSubjectPurpose(number, subject);
  const period = servicePeriodText(invoice);
  return period === undefined ? what : `${what}, ${text.servicePeriod(period)}`;
}

/** The same of a Penerimaan Pelanggan: a posted one that received Tunai. */
export function hasPaymentReceipt({ status, cash_received }: CustomerPayment): boolean {
  return status === 'POSTED' && isPositive(cash_received);
}

/**
 * The PPN the Kuitansi of a Faktur Penjualan leaves out because the Pelanggan pays it to the state:
 * what the invoice collects less the PPN of its Nota Kredit, which is their Total less what they
 * took off the Tagihan bersih.
 */
export function receiptPpnCollected({
  ppn_collected: collected,
  net_total: netTotal,
  total_after_credit_notes: after = netTotal,
  settlement,
}: SalesInvoice): string {
  if (!isPositive(collected)) {
    return collected;
  }
  const cancelled = sumAmounts((settlement?.credit_notes ?? []).map(({ total }) => total));
  return subtractAmounts(collected, subtractAmounts(cancelled, subtractAmounts(netTotal, after)));
}
