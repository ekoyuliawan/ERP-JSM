import type { InvoiceHandover, InvoiceHandoverSummary } from '../lib/api/client';
import { admin } from './auth';
import { idr, sinar } from './fixtures';

const actor = { id: admin.id, name: admin.name, email: admin.email };

export const handedInvoice = {
  id: '0190f1d2-0000-7000-8000-00000000f001',
  kind: 'SALES_INVOICE' as const,
  number: 'INV/2026/03/0001',
  invoice_date: '2026-03-10',
  due_date: '2026-04-09',
  tax_invoice_number: '04002600000000001',
  total: '13320000',
  status: 'POSTED' as const,
};

export const handoverId = '0190f1d2-0000-7000-8000-00000000a001';

/** A Tanda Terima of one Faktur of PT Sinar Jaya, still waiting to be received. */
export function awaitingHandover(fields: Partial<InvoiceHandover> = {}): InvoiceHandover {
  return {
    id: handoverId,
    number: 'TTF/2026/03/0001',
    status: 'AWAITING',
    customer: sinar,
    billing_address: 'Jl. Gatot Subroto 1, Jakarta',
    handover_date: '2026-03-15',
    enclosures: ['INVOICE', 'TAX_INVOICE'],
    invoices: [handedInvoice],
    total: '13320000',
    currency: idr,
    version: 1,
    created_by: actor,
    created_at: '2026-03-15T02:00:00Z',
    ...fields,
  };
}

export function receivedHandover(): InvoiceHandover {
  return awaitingHandover({
    status: 'RECEIVED',
    version: 2,
    receipt: {
      recipient_name: 'Ibu Rina',
      received_date: '2026-03-17',
      recorded_by: actor,
      recorded_at: '2026-03-17T03:00:00Z',
    },
  });
}

export function handoverSummary(
  fields: Partial<InvoiceHandoverSummary> = {},
): InvoiceHandoverSummary {
  return {
    id: handoverId,
    number: 'TTF/2026/03/0001',
    status: 'AWAITING',
    customer: sinar,
    handover_date: '2026-03-15',
    total: '13320000',
    currency: idr,
    ...fields,
  };
}
