import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type ReceiveWithholdingCertificatesInput,
  type UnreceivedWithholdingCertificates,
  type WithholdingCertificateFilterOptions,
  type WithholdingCertificatePage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';
import {
  type WithholdingCertificateSearch,
  withholdingCertificateQuery,
} from '../lib/withholdingCertificateSearch';

async function fetchWithholdingCertificates(
  search: WithholdingCertificateSearch,
): Promise<WithholdingCertificatePage> {
  return unwrap(
    await api.GET('/api/v1/withholding-certificates', {
      params: { query: withholdingCertificateQuery(search) },
    }),
    'daftar Bukti Potong',
  );
}

/** One page of the list; a range the server would reject (inverted dates) is not asked for. */
export function useWithholdingCertificates(search: WithholdingCertificateSearch, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.withholdingCertificates.list(search),
    queryFn: () => fetchWithholdingCertificates(search),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchFilterOptions(): Promise<WithholdingCertificateFilterOptions> {
  return unwrap(
    await api.GET('/api/v1/withholding-certificates/filter-options'),
    'pilihan filter Bukti Potong',
  );
}

/** The Pelanggan the list can be narrowed to: every one, inactive too. */
export function useWithholdingCertificateFilterOptions() {
  return useQuery({
    queryKey: queryKeys.withholdingCertificates.filterOptions,
    queryFn: fetchFilterOptions,
    retry: false,
  });
}

async function fetchUnreceived(asOf: string): Promise<UnreceivedWithholdingCertificates> {
  return unwrap(
    await api.GET('/api/v1/reports/unreceived-withholding-certificates', {
      params: { query: { as_of: asOf } },
    }),
    'laporan Bukti Potong belum diterima',
  );
}

/** How many Bukti Potong the report of those not received holds as of a date. */
export async function countUnreceivedWithholdingCertificates(asOf: string): Promise<number> {
  return (await fetchUnreceived(asOf)).totals.count;
}

export function useUnreceivedWithholdingCertificates(asOf: string) {
  return useQuery({
    queryKey: queryKeys.withholdingCertificates.unreceivedAsOf(asOf),
    queryFn: () => fetchUnreceived(asOf),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/**
 * A receipt or its cancellation moves certificates between the list's statuses and the report. Also
 * after a refusal: it says the list shown is no longer what is stored.
 */
function useReloadWithholdingCertificates() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.withholdingCertificates.all });
}

export function useReceiveWithholdingCertificates() {
  const reload = useReloadWithholdingCertificates();
  return useMutation({
    mutationFn: async (body: ReceiveWithholdingCertificatesInput) =>
      unwrap(
        await api.POST('/api/v1/withholding-certificates/receive', { body }),
        'catat Bukti Potong',
      ),
    onSettled: reload,
  });
}

/** The corrected Bukti Potong the Pelanggan handed over for Bukti Potong that wait for a correction. */
export function useReceiveWithholdingCorrections() {
  const reload = useReloadWithholdingCertificates();
  return useMutation({
    mutationFn: async (body: ReceiveWithholdingCertificatesInput) =>
      unwrap(
        await api.POST('/api/v1/withholding-certificates/receive-correction', { body }),
        'catat Bukti Potong pembetulan',
      ),
    onSettled: reload,
  });
}

export function useCancelWithholdingReceipt() {
  const reload = useReloadWithholdingCertificates();
  return useMutation({
    mutationFn: async (certificateIds: string[]) =>
      unwrap(
        await api.POST('/api/v1/withholding-certificates/cancel-receipt', {
          body: { certificate_ids: certificateIds },
        }),
        'batalkan penerimaan Bukti Potong',
      ),
    onSettled: reload,
  });
}
