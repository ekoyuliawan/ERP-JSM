// What Ctrl K finds: one Pelanggan, the latest of their Faktur, and how many match.
import { type Schemas, idr } from '../fixtures.ts';

const cakra = 'PT Cakra Buana Logistik';

const faktur = (
  at: number,
  code: string,
  date: string,
  total: string,
): Schemas['SearchDocument'] => ({
  id: `0190f1d2-0000-7000-8000-00000000f00${String(at)}`,
  kind: 'SALES_INVOICE',
  code,
  subject: cakra,
  date,
  total,
  currency: idr,
  voided: at === 4,
});

export const found: Schemas['SearchResults'] = {
  parties: [
    {
      kind: 'CUSTOMER',
      id: '0190f1d2-0000-7000-8000-00000000c001',
      code: 'CAKRA',
      name: cakra,
      is_active: true,
    },
  ],
  documents: [
    faktur(1, 'DRAFT-0012', '2026-04-14', '24420000'),
    faktur(2, 'INV/2026/04/0013', '2026-04-12', '87412500'),
    faktur(3, 'INV/2026/04/0010', '2026-04-09', '123876000'),
    faktur(4, 'INV/2026/04/0008', '2026-04-07', '128205000'),
  ],
  counts: [
    { kind: 'CUSTOMER', count: 1 },
    { kind: 'SALES_INVOICE', count: 14 },
  ],
};

export const nothingFound: Schemas['SearchResults'] = { parties: [], documents: [], counts: [] };
