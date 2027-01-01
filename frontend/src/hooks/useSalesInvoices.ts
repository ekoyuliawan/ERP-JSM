import { useQuery } from '@tanstack/react-query';

import {
  api,
  type LastPrice,
  type OpenCustomerDeposit,
  type SalesInvoice,
  type SalesInvoiceFilterOptions,
  type SalesInvoiceFormOptions,
  type SalesInvoiceInput,
  type SalesInvoicePage,
  type SalesInvoiceReview,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import { documentListQuery } from '../lib/documentSearch';
import { queryKeys } from '../lib/queryKeys';
import type { SalesInvoiceSearch } from '../lib/salesInvoiceSearch';
import { settlementListQuery } from '../lib/settlementSearch';
import { salesInvoices } from '../lib/sourceDocuments';
import { type TaxInvoiceChange, taxInvoiceListQuery } from '../lib/taxInvoiceForm';
import { useDocumentChange } from './useSourceDocument';
import { useAskedAhead } from './useAskedAhead';

const keys = queryKeys.salesInvoices;

/** One page of the list, for the document list module. */
export async function fetchSalesInvoices(search: SalesInvoiceSearch): Promise<SalesInvoicePage> {
  return unwrap(
    await api.GET('/api/v1/sales-invoices', {
      params: { query: settlementListQuery(taxInvoiceListQuery(documentListQuery(search))) },
    }),
    'daftar Faktur Penjualan',
  );
}

/** How many posted invoices with PPN still have no Faktur Pajak recorded. */
export async function countSalesInvoicesWithoutTaxInvoice(): Promise<number> {
  const page = unwrap(
    await api.GET('/api/v1/sales-invoices', {
      params: { query: { tax_invoice_recorded: false, page_size: 1 } },
    }),
    'daftar Faktur Penjualan',
  );
  return page.total;
}

/** The invoices longest past their due date, and how many there are past it in all (#538). */
export function useOverdueSalesInvoices(shown: number, { enabled = true } = {}) {
  return useQuery({
    enabled,
    // Under the lists, so a Posting, a payment or a Void reloads it.
    queryKey: keys.list(`overdue-first-${String(shown)}`),
    queryFn: async (): Promise<SalesInvoicePage> =>
      unwrap(
        await api.GET('/api/v1/sales-invoices', {
          params: { query: { queue: 'OVERDUE', sort: 'due_date', page_size: shown } },
        }),
        'daftar Faktur Penjualan',
      ),
    retry: false,
  });
}

async function fetchFilterOptions(): Promise<SalesInvoiceFilterOptions> {
  return unwrap(
    await api.GET('/api/v1/sales-invoices/filter-options'),
    'pilihan filter Faktur Penjualan',
  );
}

export function useSalesInvoiceFilterOptions() {
  return useQuery({
    queryKey: keys.filterOptions,
    queryFn: fetchFilterOptions,
    retry: false,
  });
}

export function useRecordTaxInvoice() {
  return useDocumentChange(salesInvoices, async ({ id, ...body }: TaxInvoiceChange) =>
    unwrap(
      await api.PUT('/api/v1/sales-invoices/{salesInvoiceId}/tax-invoice', {
        params: { path: { salesInvoiceId: id } },
        body,
      }),
      'catat Faktur Pajak',
    ),
  );
}

/** The form endpoints of Faktur Penjualan, for the document form module. */
export const salesInvoiceFormApi = {
  fetchOptions: async (): Promise<SalesInvoiceFormOptions> => {
    return unwrap(await api.GET('/api/v1/sales-invoices/form-options'), 'pilihan Faktur Penjualan');
  },
  create: async (body: SalesInvoiceInput): Promise<SalesInvoice> => {
    return unwrap(await api.POST('/api/v1/sales-invoices', { body }), 'simpan Faktur Penjualan');
  },
  update: async ({
    id,
    version,
    body,
  }: DocumentUpdate<SalesInvoiceInput>): Promise<SalesInvoice> => {
    return unwrap(
      await api.PUT('/api/v1/sales-invoices/{salesInvoiceId}', {
        params: { path: { salesInvoiceId: id } },
        body: { ...body, version },
      }),
      'simpan Faktur Penjualan',
    );
  },
};

async function fetchOpenCustomerDeposits(customerId: string): Promise<OpenCustomerDeposit[]> {
  const page = unwrap(
    await api.GET('/api/v1/sales-invoices/open-deposits', {
      params: { query: { customer_id: customerId } },
    }),
    'uang muka Pelanggan',
  );
  return page.items;
}

/**
 * The Uang Muka Pelanggan with something left of a Pelanggan; nothing is asked until one is
 * chosen.
 */
export function useOpenCustomerDeposits(customerId: string) {
  const askedAhead = useAskedAhead();
  return useQuery({
    ...askedAhead,
    queryKey: queryKeys.salesInvoices.openDepositsOf(customerId),
    queryFn: () => fetchOpenCustomerDeposits(customerId),
    enabled: customerId !== '',
    retry: false,
  });
}

async function fetchLastPrices(customerId: string): Promise<LastPrice[]> {
  return unwrap(
    await api.GET('/api/v1/sales-invoices/last-prices', {
      params: { query: { customer_id: customerId } },
    }),
    'harga terakhir',
  ).items;
}

/** What each Barang/Jasa was last billed to the Pelanggan at; nothing is asked before one is chosen. */
export function useLastPrices(customerId: string) {
  return useQuery({
    queryKey: keys.lastPricesOf(customerId),
    queryFn: () => fetchLastPrices(customerId),
    enabled: customerId !== '',
    // Each new line asks again, so one answer serves a form's lines for a little while.
    staleTime: 30_000,
    retry: false,
  });
}

async function fetchReview(id: string): Promise<SalesInvoiceReview> {
  return unwrap(
    await api.GET('/api/v1/sales-invoices/{salesInvoiceId}/review', {
      params: { path: { salesInvoiceId: id } },
    }),
    'catatan pemeriksaan',
  );
}

/** The notes of the server about a Diajukan invoice. */
export function useSalesInvoiceReview(id: string, version: number, enabled: boolean) {
  return useQuery({
    queryKey: keys.reviewOf(id, version),
    queryFn: () => fetchReview(id),
    enabled,
    // Another invoice or a period may have moved since the last visit.
    staleTime: 0,
    retry: false,
  });
}
