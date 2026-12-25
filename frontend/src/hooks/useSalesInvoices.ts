import { useQuery } from '@tanstack/react-query';

import {
  api,
  type SalesInvoice,
  type SalesInvoiceFilterOptions,
  type SalesInvoiceFormOptions,
  type SalesInvoiceInput,
  type SalesInvoicePage,
  type TaxInvoiceInput,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import { documentListQuery } from '../lib/documentSearch';
import { queryKeys } from '../lib/queryKeys';
import type { SalesInvoiceSearch } from '../lib/salesInvoiceSearch';
import { salesInvoices } from '../lib/sourceDocuments';
import { useDocumentChange } from './useSourceDocument';

const keys = queryKeys.salesInvoices;

/** One page of the list, for the document list module. */
export async function fetchSalesInvoices(search: SalesInvoiceSearch): Promise<SalesInvoicePage> {
  // The URL keeps the Faktur Pajak filter as text; the endpoint takes it as a boolean.
  const { tax_invoice_recorded: taxInvoiceRecorded, ...query } = documentListQuery(search);
  return unwrap(
    await api.GET('/api/v1/sales-invoices', {
      params: {
        query: {
          ...query,
          ...(taxInvoiceRecorded === 'missing' ? { tax_invoice_recorded: false } : {}),
        },
      },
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

export interface TaxInvoiceChange extends TaxInvoiceInput {
  id: string;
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
