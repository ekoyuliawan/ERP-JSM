import { z } from 'zod';

import type { SalesInvoiceStatus } from './api/client';
import type { operations } from './api/schema';

export const salesInvoiceStatuses = [
  'DRAFT',
  'SUBMITTED',
  'POSTED',
  'VOIDED',
] as const satisfies readonly SalesInvoiceStatus[];

export const salesInvoicePageSize = 50;

// An empty value means no filter. A hand-edited or stale URL falls back to the first page of
// every Sales Invoice instead of failing the page.
const dateBound = z
  .union([z.iso.date(), z.literal('')])
  .default('')
  .catch('');

export const salesInvoiceSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  customer_id: z
    .union([z.uuid(), z.literal('')])
    .default('')
    .catch(''),
  status: z
    .enum(['all', ...salesInvoiceStatuses])
    .default('all')
    .catch('all'),
  invoice_date_from: dateBound,
  invoice_date_to: dateBound,
  due_date_from: dateBound,
  due_date_to: dateBound,
});

export type SalesInvoiceSearch = z.infer<typeof salesInvoiceSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const salesInvoiceSearchDefaults: SalesInvoiceSearch = {
  page: 1,
  customer_id: '',
  status: 'all',
  invoice_date_from: '',
  invoice_date_to: '',
  due_date_from: '',
  due_date_to: '',
};

const dateFilters = [
  'invoice_date_from',
  'invoice_date_to',
  'due_date_from',
  'due_date_to',
] as const;

export type SalesInvoiceDateFilter = (typeof dateFilters)[number];

/** Whether every range ends on or after it starts; ISO dates compare correctly as text. */
export function rangesValid(search: SalesInvoiceSearch): boolean {
  const ordered = (from: string, to: string) => from === '' || to === '' || from <= to;
  return (
    ordered(search.invoice_date_from, search.invoice_date_to) &&
    ordered(search.due_date_from, search.due_date_to)
  );
}

export function isFiltered(search: SalesInvoiceSearch): boolean {
  return (
    search.customer_id !== '' ||
    search.status !== 'all' ||
    dateFilters.some((filter) => search[filter] !== '')
  );
}

type SalesInvoiceListQuery = NonNullable<operations['listSalesInvoices']['parameters']['query']>;

export function listQuery(search: SalesInvoiceSearch) {
  const query: SalesInvoiceListQuery = { page: search.page, page_size: salesInvoicePageSize };
  if (search.customer_id !== '') {
    query.customer_id = search.customer_id;
  }
  if (search.status !== 'all') {
    query.status = search.status;
  }
  for (const filter of dateFilters) {
    if (search[filter] !== '') {
      query[filter] = search[filter];
    }
  }
  return query;
}
