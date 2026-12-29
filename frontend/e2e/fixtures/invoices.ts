// Faktur Penjualan as long, as crowded, and as unfinished as the checks need them.
import {
  type Schemas,
  customer,
  draft,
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
export const long: Schemas['SalesInvoice'] = {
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
export const longDraft: Schemas['SalesInvoice'] = {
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
