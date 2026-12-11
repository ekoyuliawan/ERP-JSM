import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type CreateFiscalYearRequest,
  type FiscalPeriod,
  type FiscalYear,
  type FiscalYearPage,
} from '../lib/api/client';
import { failureOf } from '../lib/api/errors';
import { type FiscalYearSearch, listQuery } from '../lib/fiscalYearSearch';

const fiscalYearsQueryKey = ['fiscal-years'] as const;

async function fetchFiscalYears(search: FiscalYearSearch): Promise<FiscalYearPage> {
  const { data, error, response } = await api.GET('/api/v1/fiscal-years', {
    params: { query: listQuery(search) },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'daftar Tahun Fiskal');
}

// The previous page stays on screen while the next one loads, so the list does not flash.
export function useFiscalYears(search: FiscalYearSearch) {
  return useQuery({
    queryKey: [...fiscalYearsQueryKey, search],
    queryFn: () => fetchFiscalYears(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function createFiscalYear(body: CreateFiscalYearRequest): Promise<FiscalYear> {
  const { data, error, response } = await api.POST('/api/v1/fiscal-years', { body });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'buat Tahun Fiskal');
}

export type FiscalPeriodChange = 'close' | 'reopen';

export interface FiscalPeriodTransition {
  change: FiscalPeriodChange;
  period: FiscalPeriod;
}

async function transitionFiscalPeriod({
  change,
  period,
}: FiscalPeriodTransition): Promise<FiscalPeriod> {
  const options = {
    params: { path: { fiscalPeriodId: period.id } },
    body: { version: period.version },
  };
  const { data, error, response } =
    change === 'close'
      ? await api.POST('/api/v1/fiscal-periods/{fiscalPeriodId}/close', options)
      : await api.POST('/api/v1/fiscal-periods/{fiscalPeriodId}/reopen', options);
  if (data !== undefined) {
    return data;
  }
  throw failureOf(
    response,
    error,
    change === 'close' ? 'tutup Periode Fiskal' : 'buka kembali Periode Fiskal',
  );
}

// Every outcome reloads the list: a success changes which periods may change next, and a
// rejection means the list on screen is out of date.
export function useCreateFiscalYear() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createFiscalYear,
    onSettled: () => queryClient.invalidateQueries({ queryKey: fiscalYearsQueryKey }),
  });
}

export function useTransitionFiscalPeriod() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: transitionFiscalPeriod,
    onSettled: () => queryClient.invalidateQueries({ queryKey: fiscalYearsQueryKey }),
  });
}
