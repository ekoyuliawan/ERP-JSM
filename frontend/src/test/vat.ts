import type { VATReport, VATRow } from '../lib/api/client';
import { idr, receivables } from './fixtures';

const nothing = { rows: [], total_dpp: '0', total_ppn: '0' };

/** The Laporan PPN of March 2026 with nothing in it. */
export const emptyVatReport: VATReport = {
  currency: idr,
  period: '2026-03',
  date_from: '2026-03-01',
  date_to: '2026-03-31',
  output: nothing,
  credit_notes: nothing,
  input: nothing,
  output_collected: nothing,
  output_not_received: nothing,
  input_without_tax_invoice: nothing,
  input_not_creditable: nothing,
  voided_later: [],
  balance: '0',
  output_ledger: { account: receivables, reported: '0', movement: '0', difference: '0' },
  input_ledger: { account: null, reported: '0', movement: null, difference: null },
};

/** A Faktur Penjualan of 12.000.000 as the Laporan PPN lists it. */
export const vatRow: VATRow = {
  kind: 'SALES_INVOICE',
  document_id: '0190f1d2-0000-7000-8000-000000001001',
  document_number: 'INV/2026/03/0001',
  document_date: '2026-03-10',
  tax_invoice_number: '04002600000012345',
  tax_invoice_date: '2026-03-10',
  party_name: 'PT Sinar Jaya',
  party_npwp: '0012345678901000',
  dpp: '11000000',
  ppn: '1320000',
  late_credit: false,
  void_date: null,
  receipt_voided: false,
};
