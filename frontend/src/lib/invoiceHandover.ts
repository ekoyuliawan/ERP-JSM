import { z } from 'zod';

import type { InvoiceHandoverEnclosure, InvoiceHandoverStatus } from './api/client';
import { requiredDate } from './dates';
import { dateBound, listOrderFilters, optionalId } from './documentSearch';
import { messages } from './messages';

const text = messages.invoiceHandovers;

export const invoiceHandoverPageSize = 50;

export const handoverStatuses = [
  'AWAITING',
  'RECEIVED',
  'CANCELLED',
] as const satisfies readonly InvoiceHandoverStatus[];

/** Every Kelengkapan, in the order it is ticked and printed. */
export const handoverEnclosures = [
  'INVOICE',
  'TAX_INVOICE',
  'RECEIPT',
  'CONTRACT',
  'WORK_REPORT',
] as const satisfies readonly InvoiceHandoverEnclosure[];

/** The queue besides all of them: those not yet Diterima. */
export const handoverQueue = 'AWAITING';

/** The URL search of the list: its filters, sort, queue and page; an empty value means none. */
export const invoiceHandoverSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  ...listOrderFilters(['code', 'customer', 'date', 'total']),
  queue: z
    .union([z.literal(handoverQueue), z.literal('')])
    .default('')
    .catch(''),
  status: z
    .union([z.enum(handoverStatuses), z.literal('')])
    .default('')
    .catch(''),
  customer_id: optionalId,
  date_from: dateBound,
  date_to: dateBound,
  /** An older address searched the number by itself; the route reads it as the word searched. */
  number: z.string().optional().catch(undefined),
});

export type InvoiceHandoverSearch = z.infer<typeof invoiceHandoverSearchSchema>;

export const invoiceHandoverSearchDefaults: InvoiceHandoverSearch = {
  page: 1,
  search: '',
  sort: '',
  queue: '',
  status: '',
  customer_id: '',
  date_from: '',
  date_to: '',
};

/** How many filters are set, the queue and the word searched among them; the range is one. */
export function handoverFilterCount(search: InvoiceHandoverSearch): number {
  const {
    search: word,
    queue,
    status,
    customer_id: customer,
    date_from: from,
    date_to: to,
  } = search;
  return [word, queue, status, customer, from || to].filter((value) => value !== '').length;
}

/** The URL search of the form: the Faktur Penjualan and Pelanggan it starts filled in with. */
export const newHandoverSearchSchema = z.object({
  customer_id: optionalId,
  invoice_id: optionalId,
});

/** Field names follow the API, so a server error lands on its input. */
export const handoverSchema = z.object({
  customer_id: z.string().min(1, { error: text.customerRequired }),
  handover_date: requiredDate(text.handoverDateRequired),
  invoice_ids: z.array(z.string()).min(1, { error: text.invoicesRequired }),
  enclosures: z.array(z.enum(handoverEnclosures)),
  other_enclosures: z.string(),
  notes: z.string(),
});

export type HandoverValues = z.infer<typeof handoverSchema>;

export const handoverFields = [
  'customer_id',
  'handover_date',
  'invoice_ids',
  'enclosures',
  'other_enclosures',
  'notes',
] as const;

export const handoverReceiptSchema = z.object({
  recipient_name: z.string().trim().min(1, { error: text.recipientRequired }),
  received_date: requiredDate(text.receivedDateRequired),
});

export type HandoverReceiptValues = z.infer<typeof handoverReceiptSchema>;

export const handoverReceiptFields = ['recipient_name', 'received_date'] as const;

export const handoverCancelSchema = z.object({
  reason: z.string().trim().min(1, { error: text.reasonRequired }),
});

export type HandoverCancelValues = z.infer<typeof handoverCancelSchema>;

export const handoverCancelFields = ['reason'] as const;
