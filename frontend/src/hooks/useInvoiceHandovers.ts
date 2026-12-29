import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type CreateInvoiceHandoverRequest,
  type InvoiceHandover,
  type InvoiceHandoverPage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { type InvoiceHandoverSearch, invoiceHandoverPageSize } from '../lib/invoiceHandover';
import { invalidateEntity, queryKeys } from '../lib/queryKeys';

async function fetchInvoiceHandovers(search: InvoiceHandoverSearch): Promise<InvoiceHandoverPage> {
  const { page, search: word, sort, queue, status } = search;
  const { customer_id: customerId, date_from: from, date_to: to } = search;
  return unwrap(
    await api.GET('/api/v1/invoice-handovers', {
      params: {
        query: {
          page,
          page_size: invoiceHandoverPageSize,
          ...(word === '' ? {} : { search: word }),
          ...(sort === '' ? {} : { sort }),
          ...(queue === '' ? {} : { queue }),
          ...(status === '' ? {} : { status }),
          ...(customerId === '' ? {} : { customer_id: customerId }),
          ...(from === '' ? {} : { date_from: from }),
          ...(to === '' ? {} : { date_to: to }),
        },
      },
    }),
    'daftar Tanda Terima Faktur',
  );
}

// The previous page stays on screen while the next one loads, so the table does not flash.
export function useInvoiceHandovers(search: InvoiceHandoverSearch, asked: boolean) {
  return useQuery({
    queryKey: queryKeys.invoiceHandovers.list(search),
    queryFn: () => fetchInvoiceHandovers(search),
    placeholderData: keepPreviousData,
    enabled: asked,
    retry: false,
  });
}

/** Every Tanda Terima holding a Faktur Penjualan or Uang Muka, cancelled ones too. */
export function useHandoversOfInvoice(salesInvoiceId: string, asked: boolean) {
  return useQuery({
    queryKey: queryKeys.invoiceHandovers.list({ sales_invoice_id: salesInvoiceId }),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/invoice-handovers', {
          params: { query: { sales_invoice_id: salesInvoiceId, page_size: 200 } },
        }),
        'Tanda Terima faktur',
      ),
    enabled: asked,
    retry: false,
  });
}

export function useInvoiceHandoverFilterOptions() {
  return useQuery({
    queryKey: queryKeys.invoiceHandovers.filterOptions,
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/invoice-handovers/filter-options'),
        'pilihan filter Tanda Terima Faktur',
      ),
    retry: false,
  });
}

/** The Pelanggan with invoices to hand over, and the invoices of the one named, if any. */
export function useInvoiceHandoverFormOptions(customerId: string, asked = true) {
  return useQuery({
    queryKey: queryKeys.invoiceHandovers.formOptionsOf(customerId),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/invoice-handovers/form-options', {
          params: { query: customerId === '' ? {} : { customer_id: customerId } },
        }),
        'pilihan Tanda Terima Faktur',
      ),
    enabled: asked,
    retry: false,
  });
}

export function useInvoiceHandover(id: string) {
  return useQuery({
    queryKey: queryKeys.invoiceHandovers.detail(id),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/invoice-handovers/{invoiceHandoverId}', {
          params: { path: { invoiceHandoverId: id } },
        }),
        'Tanda Terima Faktur',
      ),
    retry: false,
  });
}

export function useCreateInvoiceHandover() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateInvoiceHandoverRequest) =>
      unwrap(await api.POST('/api/v1/invoice-handovers', { body }), 'simpan Tanda Terima Faktur'),
    onSuccess: (created) => {
      queryClient.setQueryData(queryKeys.invoiceHandovers.detail(created.id), created);
      void invalidateEntity(queryClient, 'invoiceHandovers');
    },
    onError: () => {
      void invalidateEntity(queryClient, 'invoiceHandovers');
    },
  });
}

export type HandoverChange =
  | { action: 'receipt'; body: { recipient_name: string; received_date: string } }
  | { action: 'cancel'; body: { reason: string } };

async function sendChange(
  { id, version }: InvoiceHandover,
  change: HandoverChange,
): Promise<InvoiceHandover> {
  const params = { path: { invoiceHandoverId: id } };
  return change.action === 'receipt'
    ? unwrap(
        await api.POST('/api/v1/invoice-handovers/{invoiceHandoverId}/receipt', {
          params,
          body: { ...change.body, version },
        }),
        'catat penerimaan Tanda Terima',
      )
    : unwrap(
        await api.POST('/api/v1/invoice-handovers/{invoiceHandoverId}/cancel', {
          params,
          body: { ...change.body, version },
        }),
        'batalkan Tanda Terima',
      );
}

/**
 * Catat penerimaan or Batalkan. The answer is written under the detail; a failure reloads it, so
 * a version conflict shows the newer data.
 */
export function useChangeInvoiceHandover(current: InvoiceHandover) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (change: HandoverChange) => sendChange(current, change),
    onSuccess: (changed) => {
      queryClient.setQueryData(queryKeys.invoiceHandovers.detail(changed.id), changed);
      void invalidateEntity(queryClient, 'invoiceHandovers');
    },
    onError: () => {
      void invalidateEntity(queryClient, 'invoiceHandovers');
    },
  });
}
