import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type SalesInvoice,
  type SalesInvoiceFilterOptions,
  type SalesInvoiceFormOptions,
  type SalesInvoiceInput,
  type SalesInvoicePage,
} from '../lib/api/client';
import { failureOf } from '../lib/api/errors';
import { type SalesInvoiceSearch, listQuery } from '../lib/salesInvoiceSearch';

const salesInvoicesQueryKey = ['sales-invoices'] as const;

async function fetchSalesInvoices(search: SalesInvoiceSearch): Promise<SalesInvoicePage> {
  const { data, error, response } = await api.GET('/api/v1/sales-invoices', {
    params: { query: listQuery(search) },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'daftar Faktur Penjualan');
}

// The previous page stays on screen while the next one loads, so the table does not flash.
// A search the server would reject (an inverted date range) is not sent at all.
export function useSalesInvoices(search: SalesInvoiceSearch, enabled: boolean) {
  return useQuery({
    queryKey: [...salesInvoicesQueryKey, 'list', search],
    queryFn: () => fetchSalesInvoices(search),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchFilterOptions(): Promise<SalesInvoiceFilterOptions> {
  const { data, error, response } = await api.GET('/api/v1/sales-invoices/filter-options');
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'pilihan filter Faktur Penjualan');
}

export function useSalesInvoiceFilterOptions() {
  return useQuery({
    queryKey: [...salesInvoicesQueryKey, 'filter-options'],
    queryFn: fetchFilterOptions,
    retry: false,
  });
}

async function fetchSalesInvoice(id: string): Promise<SalesInvoice> {
  const { data, error, response } = await api.GET('/api/v1/sales-invoices/{salesInvoiceId}', {
    params: { path: { salesInvoiceId: id } },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'Faktur Penjualan');
}

function detailKey(id: string) {
  return [...salesInvoicesQueryKey, 'detail', id] as const;
}

export function useSalesInvoice(id: string) {
  return useQuery({
    queryKey: detailKey(id),
    queryFn: () => fetchSalesInvoice(id),
    retry: false,
  });
}

async function fetchFormOptions(): Promise<SalesInvoiceFormOptions> {
  const { data, error, response } = await api.GET('/api/v1/sales-invoices/form-options');
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'pilihan Faktur Penjualan');
}

export function useSalesInvoiceFormOptions() {
  return useQuery({
    queryKey: [...salesInvoicesQueryKey, 'form-options'],
    queryFn: fetchFormOptions,
    retry: false,
  });
}

async function createSalesInvoice(body: SalesInvoiceInput): Promise<SalesInvoice> {
  const { data, error, response } = await api.POST('/api/v1/sales-invoices', { body });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'simpan Faktur Penjualan');
}

/** One invoice as of the version the User last saw; a change to it carries that version. */
export interface SalesInvoiceVersion {
  id: string;
  version: number;
}

export interface SalesInvoiceUpdate extends SalesInvoiceVersion {
  body: SalesInvoiceInput;
}

async function updateSalesInvoice({
  id,
  version,
  body,
}: SalesInvoiceUpdate): Promise<SalesInvoice> {
  const { data, error, response } = await api.PUT('/api/v1/sales-invoices/{salesInvoiceId}', {
    params: { path: { salesInvoiceId: id } },
    body: { ...body, version },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'simpan Faktur Penjualan');
}

async function deleteSalesInvoice({ id, version }: SalesInvoiceVersion): Promise<void> {
  const { error, response } = await api.DELETE('/api/v1/sales-invoices/{salesInvoiceId}', {
    params: { path: { salesInvoiceId: id }, query: { version } },
  });
  if (response.status !== 204) {
    throw failureOf(response, error, 'hapus Faktur Penjualan');
  }
}

// A save answers with the invoice as the server priced it, so its detail is updated in place
// and the lists reload. A failed save reloads everything, so a version conflict shows the newer
// data.
function useSalesInvoiceSave<Variables>(fn: (variables: Variables) => Promise<SalesInvoice>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (invoice) => {
      queryClient.setQueryData(detailKey(invoice.id), invoice);
      void queryClient.invalidateQueries({ queryKey: [...salesInvoicesQueryKey, 'list'] });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: salesInvoicesQueryKey });
    },
  });
}

export function useCreateSalesInvoice() {
  return useSalesInvoiceSave(createSalesInvoice);
}

export function useUpdateSalesInvoice() {
  return useSalesInvoiceSave(updateSalesInvoice);
}

async function submitSalesInvoice({ id, version }: SalesInvoiceVersion): Promise<SalesInvoice> {
  const { data, error, response } = await api.POST(
    '/api/v1/sales-invoices/{salesInvoiceId}/submit',
    { params: { path: { salesInvoiceId: id } }, body: { version } },
  );
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'ajukan Faktur Penjualan');
}

async function returnSalesInvoiceToDraft({
  id,
  version,
}: SalesInvoiceVersion): Promise<SalesInvoice> {
  const { data, error, response } = await api.POST(
    '/api/v1/sales-invoices/{salesInvoiceId}/return-to-draft',
    { params: { path: { salesInvoiceId: id } }, body: { version } },
  );
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'kembalikan Faktur Penjualan ke Draf');
}

// A status change answers with the invoice as it now is, like a save.
export function useSubmitSalesInvoice() {
  return useSalesInvoiceSave(submitSalesInvoice);
}

export function useReturnSalesInvoiceToDraft() {
  return useSalesInvoiceSave(returnSalesInvoiceToDraft);
}

// After a delete the invoice is gone: its detail is dropped rather than reloaded (which would
// only answer 404 while the page navigates away), and the lists reload. A failed delete
// reloads everything, so a version conflict shows the newer data.
export function useDeleteSalesInvoice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteSalesInvoice,
    onSuccess: (_, { id }) => {
      queryClient.removeQueries({ queryKey: detailKey(id) });
      void queryClient.invalidateQueries({ queryKey: [...salesInvoicesQueryKey, 'list'] });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: salesInvoicesQueryKey });
    },
  });
}

async function postSalesInvoice({ id, version }: SalesInvoiceVersion): Promise<SalesInvoice> {
  const { data, error, response } = await api.POST('/api/v1/sales-invoices/{salesInvoiceId}/post', {
    params: { path: { salesInvoiceId: id } },
    body: { version },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'posting Faktur Penjualan');
}

export function usePostSalesInvoice() {
  return useSalesInvoiceSave(postSalesInvoice);
}

export interface SalesInvoiceVoid extends SalesInvoiceVersion {
  void_date: string;
  reason: string;
}

async function voidSalesInvoice({
  id,
  version,
  void_date,
  reason,
}: SalesInvoiceVoid): Promise<SalesInvoice> {
  const { data, error, response } = await api.POST('/api/v1/sales-invoices/{salesInvoiceId}/void', {
    params: { path: { salesInvoiceId: id } },
    body: { version, void_date, reason },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'void Faktur Penjualan');
}

export function useVoidSalesInvoice() {
  return useSalesInvoiceSave(voidSalesInvoice);
}
