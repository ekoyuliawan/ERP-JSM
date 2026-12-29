// Tanda Terima Faktur: a Pelanggan's five Faktur, handed over and received.
import { type Schemas, customer, idr, user } from '../fixtures.ts';

const handedInvoices: Schemas['InvoiceHandoverInvoice'][] = [1, 2, 3, 4, 5].map((n) => ({
  id: `0190f1d2-0000-7000-8000-00000000fa0${String(n)}`,
  kind: 'SALES_INVOICE',
  number: `INV/2026/03/000${String(n)}`,
  status: 'POSTED',
  invoice_date: '2026-03-10',
  due_date: '2026-04-09',
  tax_invoice_number: `0400260000000000${String(n)}`,
  total: '13320000',
}));

export const handover: Schemas['InvoiceHandover'] = {
  id: '0190f1d2-0000-7000-8000-00000000a001',
  number: 'TTF/2026/03/0001',
  status: 'RECEIVED',
  customer,
  billing_address: 'Jl. Gatot Subroto 1, Jakarta',
  handover_date: '2026-03-15',
  enclosures: ['INVOICE', 'TAX_INVOICE', 'CONTRACT'],
  other_enclosures: 'Rekap absensi Maret 2026',
  notes: 'Diserahkan lewat kurir.',
  invoices: handedInvoices,
  total: '66600000',
  currency: idr,
  version: 2,
  created_by: user,
  created_at: '2026-03-15T02:00:00Z',
  receipt: {
    recipient_name: 'Ibu Rina Wulandari',
    received_date: '2026-03-17',
    recorded_by: user,
    recorded_at: '2026-03-17T03:00:00Z',
  },
};

export const handovers: Schemas['InvoiceHandoverPage'] = {
  items: [
    {
      id: handover.id,
      number: handover.number,
      status: handover.status,
      customer,
      handover_date: handover.handover_date,
      received_date: '2026-03-17',
      recipient_name: 'Ibu Rina Wulandari',
      total: handover.total,
      currency: idr,
    },
  ],
  total: 1,
  summary: { queues: { all: 12, awaiting: 3 }, counted: { count: 11, total: '6993943500' } },
};

export const handoverFormOptions: Schemas['InvoiceHandoverFormOptions'] = {
  currency: idr,
  customers: [customer],
  invoices: handedInvoices,
};
