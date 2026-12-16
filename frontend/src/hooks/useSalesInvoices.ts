import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type SalesInvoice,
  type SalesInvoiceFilterOptions,
  type SalesInvoiceFormOptions,
  type SalesInvoiceInput,
  type SalesInvoicePage,
} from '../lib/api/client';
import { unwrap, unwrapEmpty } from '../lib/api/errors';
import { invalidateLedger, invalidateEntity, queryKeys } from '../lib/queryKeys';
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

async function fetchSalesInvoice(id: string): Promise<SalesInvoice> {
  return unwrap(
    await api.GET('/api/v1/sales-invoices/{salesInvoiceId}', {
      params: { path: { salesInvoiceId: id } },
    }),
    'Faktur Penjualan',
  );
}

export function useSalesInvoice(id: string) {
  return useQuery({
    queryKey: keys.detail(id),
    queryFn: () => fetchSalesInvoice(id),
    retry: false,
  });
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
  return unwrap(
    await api.PUT('/api/v1/sales-invoices/{salesInvoiceId}', {
      params: { path: { salesInvoiceId: id } },
      body: { ...body, version },
    }),
    'simpan Faktur Penjualan',
  );
}

async function deleteSalesInvoice({ id, version }: SalesInvoiceVersion): Promise<void> {
  unwrapEmpty(
    await api.DELETE('/api/v1/sales-invoices/{salesInvoiceId}', {
      params: { path: { salesInvoiceId: id }, query: { version } },
    }),
    'hapus Faktur Penjualan',
  );
}

// A save answers with the invoice as the server priced it, so its detail is updated in place
// and the lists reload. A failed save reloads everything, so a version conflict shows the newer
// data. Posting and voiding also move the ledger.
function useSalesInvoiceSave<Variables>(
  fn: (variables: Variables) => Promise<SalesInvoice>,
  { movesLedger = false } = {},
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (invoice) => {
      queryClient.setQueryData(keys.detail(invoice.id), invoice);
      void queryClient.invalidateQueries({ queryKey: keys.lists });
      if (movesLedger) {
        void invalidateLedger(queryClient);
      }
    },
    onError: () => {
      void invalidateEntity(queryClient, 'salesInvoices');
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
  return unwrap(
    await api.POST('/api/v1/sales-invoices/{salesInvoiceId}/submit', {
      params: { path: { salesInvoiceId: id } },
      body: { version },
    }),
    'ajukan Faktur Penjualan',
  );
}

async function returnSalesInvoiceToDraft({
  id,
  version,
}: SalesInvoiceVersion): Promise<SalesInvoice> {
  return unwrap(
    await api.POST('/api/v1/sales-invoices/{salesInvoiceId}/return-to-draft', {
      params: { path: { salesInvoiceId: id } },
      body: { version },
    }),
    'kembalikan Faktur Penjualan ke Draf',
  );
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
      queryClient.removeQueries({ queryKey: keys.detail(id) });
      void queryClient.invalidateQueries({ queryKey: keys.lists });
    },
    onError: () => {
      void invalidateEntity(queryClient, 'salesInvoices');
    },
  });
}

async function postSalesInvoice({ id, version }: SalesInvoiceVersion): Promise<SalesInvoice> {
  return unwrap(
    await api.POST('/api/v1/sales-invoices/{salesInvoiceId}/post', {
      params: { path: { salesInvoiceId: id } },
      body: { version },
    }),
    'posting Faktur Penjualan',
  );
}

export function usePostSalesInvoice() {
  return useSalesInvoiceSave(postSalesInvoice, { movesLedger: true });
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
  return unwrap(
    await api.POST('/api/v1/sales-invoices/{salesInvoiceId}/void', {
      params: { path: { salesInvoiceId: id } },
      body: { version, void_date, reason },
    }),
    'void Faktur Penjualan',
  );
}

export function useVoidSalesInvoice() {
  return useSalesInvoiceSave(voidSalesInvoice, { movesLedger: true });
}
