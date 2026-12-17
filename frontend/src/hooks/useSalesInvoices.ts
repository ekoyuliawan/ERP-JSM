import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  api,
  type SalesInvoice,
  type SalesInvoiceFilterOptions,
  type SalesInvoiceFormOptions,
  type SalesInvoiceInput,
  type SalesInvoicePage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentVersion } from '../lib/api/sourceDocumentApi';
import { queryKeys } from '../lib/queryKeys';
import { salesInvoices } from '../lib/sourceDocuments';
import { useDocumentChange, useSourceDocument } from './useSourceDocument';
import { type SalesInvoiceSearch, listQuery } from '../lib/salesInvoiceSearch';

const keys = queryKeys.salesInvoices;

async function fetchSalesInvoices(search: SalesInvoiceSearch): Promise<SalesInvoicePage> {
  return unwrap(
    await api.GET('/api/v1/sales-invoices', { params: { query: listQuery(search) } }),
    'daftar Faktur Penjualan',
  );
}

// The previous page stays on screen while the next one loads, so the table does not flash.
// A search the server would reject (an inverted date range) is not sent at all.
export function useSalesInvoices(search: SalesInvoiceSearch, enabled: boolean) {
  return useQuery({
    queryKey: keys.list(search),
    queryFn: () => fetchSalesInvoices(search),
    enabled,
    placeholderData: keepPreviousData,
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

export function useSalesInvoice(id: string) {
  return useSourceDocument(salesInvoices, id);
}

async function fetchFormOptions(): Promise<SalesInvoiceFormOptions> {
  return unwrap(await api.GET('/api/v1/sales-invoices/form-options'), 'pilihan Faktur Penjualan');
}

export function useSalesInvoiceFormOptions() {
  return useQuery({
    queryKey: keys.formOptions,
    queryFn: fetchFormOptions,
    retry: false,
  });
}

async function createSalesInvoice(body: SalesInvoiceInput): Promise<SalesInvoice> {
  return unwrap(await api.POST('/api/v1/sales-invoices', { body }), 'simpan Faktur Penjualan');
}

export interface SalesInvoiceUpdate extends DocumentVersion {
  body: SalesInvoiceInput;
}

async function updateSalesInvoice({
  id,
  version,
  body,
}: SalesInvoiceUpdate): Promise<SalesInvoice> {
  return unwrap(
    await api.PUT('/api/v1/sales-invoices/{salesInvoiceId}', {
      params: { path: { salesInvoiceId: id } },
      body: { ...body, version },
    }),
    'simpan Faktur Penjualan',
  );
}

export function useCreateSalesInvoice() {
  return useDocumentChange(salesInvoices, createSalesInvoice);
}

export function useUpdateSalesInvoice() {
  return useDocumentChange(salesInvoices, updateSalesInvoice);
}
