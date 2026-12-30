// Faktur Penjualan as long, as crowded, and as unfinished as the checks need them.
import {
  type Schemas,
  customer,
  draft,
  type CompleteLine,
  draftLines,
  huge,
  line,
  posted,
  settlement,
  unbroken,
  user,
} from '../fixtures.ts';

/** A Faktur as most are: a few lines, and its Entri Jurnal. */
export const threeLines: Schemas['SalesInvoice'] = {
  ...posted,
  lines: [1, 2, 3].map((line_no) => ({ ...line, line_no })),
};

/** More lines than a window holds, for what stays on screen while they scroll. */
export const long: Omit<Schemas['SalesInvoice'], 'lines'> & { lines: CompleteLine[] } = {
  ...posted,
  id: '0190f1d2-0000-7000-8000-00000000f006',
  lines: Array.from({ length: 60 }, (_, index) => ({ ...line, line_no: index + 1 })),
};

// The longest a Faktur gets: names with no space to turn at, amounts of 13 digits, 60 lines.
export const worst: Schemas['SalesInvoice'] = {
  ...long,
  id: '0190f1d2-0000-7000-8000-00000000f007',
  customer: { ...customer, name: unbroken },
  billed_customer: { name: unbroken, billing_address: unbroken, npwp: '0012345678901000' },
  customer_reference: unbroken,
  notes: unbroken,
  tax_invoice: {
    number: '04002600000012345',
    date: '2026-03-12',
    first_date: '2026-03-12',
    recorded_at: '2026-03-12T02:00:00Z',
    recorded_by: user,
  },
  lines: long.lines.map((each) => ({
    ...each,
    item: { ...each.item, name: unbroken },
    description: unbroken,
    quantity: '999999.999999',
    unit_price: huge,
    amount: huge,
    dpp_amount: huge,
    ppn_amount: huge,
  })),
  subtotal: huge,
  total_dpp: huge,
  total_ppn: huge,
  total: huge,
  estimated_pph23: huge,
  settlement: { ...settlement, outstanding: huge },
};

/** `long` before its Posting, which the server refuses; line 50 is priced at nothing. */
export const unposted: Schemas['SalesInvoice'] = {
  ...long,
  id: '0190f1d2-0000-7000-8000-00000000f008',
  status: 'SUBMITTED',
  lines: long.lines.map((each) =>
    each.line_no === 50 ? { ...each, unit_price: '0', amount: '0' } : each,
  ),
};

/** `worst` before its Posting. */
export const worstUnposted: Schemas['SalesInvoice'] = {
  ...worst,
  id: '0190f1d2-0000-7000-8000-00000000f009',
  status: 'SUBMITTED',
};

/** `draft` with 60 lines. */
export const longDraft: Omit<Schemas['SalesInvoice'], 'lines'> & { lines: CompleteLine[] } = {
  ...draft,
  id: '0190f1d2-0000-7000-8000-00000000f012',
  lines: Array.from({ length: 60 }, (_, index) => ({
    ...(draftLines[index % draftLines.length] ?? line),
    line_no: index + 1,
  })),
};

/** `longDraft` with names that have no space to turn at and amounts of 13 digits. */
export const worstDraft: Schemas['SalesInvoice'] = {
  ...longDraft,
  id: '0190f1d2-0000-7000-8000-00000000f013',
  customer: { ...customer, name: unbroken },
  customer_reference: unbroken,
  notes: unbroken,
  lines: longDraft.lines.map((each) => ({
    ...each,
    item: { ...each.item, name: unbroken },
    description: unbroken,
    quantity: '1',
    unit_price: huge,
  })),
};

/**
 * What the fixtures' Pelanggan was last billed at, for every Barang/Jasa of the lines but the last,
 * which is left "Belum pernah".
 */
export const lastPrices: Schemas['LastPricePage'] = {
  items: draftLines.slice(0, -1).map((each) => ({
    item_id: each.item.id,
    unit: each.unit,
    unit_price: '6200000',
    invoice_id: posted.id,
    invoice_number: 'INV/2026/02/0020',
    invoice_date: '2026-02-26',
  })),
};

/**
 * `lastPrices` at its widest: a price of 13 digits and an old date. The number stays one the system
 * gives, which is never long.
 */
export const widestLastPrices: Schemas['LastPricePage'] = {
  items: lastPrices.items.map((price) => ({
    ...price,
    unit_price: huge,
    invoice_number: 'INV/2025/12/10000',
    invoice_date: '2025-12-28',
  })),
};

const earlier = { id: posted.id, code: 'INV/2026/02/0020', invoice_date: '2026-02-26' };

/** The notes of a Diajukan Faktur, as the board Periksa shows them. */
export const review: Schemas['SalesInvoiceReview'] = {
  period_open: true,
  customer_npwp_recorded: true,
  po_missing_usual: true,
  price_differences: [
    {
      line_no: 1,
      item_name: 'Seragam Lapangan Lengkap',
      unit_price: '400000',
      last_price: '385000',
      percent: '3.9',
      invoice: earlier,
    },
  ],
  po_used: [],
  duplicates: [],
  deposit_tax_differences: [],
};

/** Every kind of note at once, and more prices and lines than are written out. */
export const crowdedReview: Schemas['SalesInvoiceReview'] = {
  ...review,
  price_differences: Array.from({ length: 12 }, (_, index) => ({
    line_no: index + 1,
    item_name: unbroken,
    unit_price: huge,
    last_price: '1',
    percent: '999999999999800.0',
    invoice: earlier,
  })),
  po_used: Array.from({ length: 5 }, (_, index) => ({
    ...earlier,
    id: `${earlier.id.slice(0, -3)}${String(100 + index)}`,
  })),
  duplicates: Array.from({ length: 5 }, (_, index) => ({
    ...earlier,
    id: `${earlier.id.slice(0, -3)}${String(200 + index)}`,
  })),
  deposit_tax_differences: [
    {
      customer_deposit_id: `${earlier.id.slice(0, -3)}300`,
      number: 'UMP/2026/02/10000',
      tax_code: 'PPN-DPP-NILAI-LAIN-11-12',
      line_tax_code: 'PPN-DPP-PENUH-11-PERSEN',
      line_nos: Array.from({ length: 12 }, (_, index) => index + 1),
    },
  ],
};
