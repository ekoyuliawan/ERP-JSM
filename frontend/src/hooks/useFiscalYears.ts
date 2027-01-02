import {
  keepPreviousData,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import {
  api,
  type CreateFiscalYearRequest,
  type FiscalPeriod,
  type FiscalYear,
  type FiscalYearPage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { type FiscalYearSearch, listQuery } from '../lib/fiscalYearSearch';
import { invalidateLedger, invalidateEntity, queryKeys } from '../lib/queryKeys';

async function fetchFiscalYears(search: FiscalYearSearch): Promise<FiscalYearPage> {
  return unwrap(
    await api.GET('/api/v1/fiscal-years', { params: { query: listQuery(search) } }),
    'daftar Tahun Fiskal',
  );
}

// The previous page stays on screen while the next one loads, so the list does not flash.
export function useFiscalYears(search: FiscalYearSearch) {
  return useQuery({
    queryKey: queryKeys.fiscalYears.list(search),
    queryFn: () => fetchFiscalYears(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/**
 * What is warned of before the period is closed; none while there is no period to close. The page
 * asks beforehand, so that the question opens at its full height and its buttons stay put, and the
 * question asks anew every time it opens.
 */
export function useCloseWarnings(periodId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.fiscalYears.closeWarnings(periodId ?? ''),
    queryFn:
      periodId === undefined
        ? skipToken
        : async () =>
            unwrap(
              await api.GET('/api/v1/fiscal-periods/{fiscalPeriodId}/close-warnings', {
                params: { path: { fiscalPeriodId: periodId } },
              }),
              'peringatan tutup Periode Fiskal',
            ),
    refetchOnMount: 'always',
    gcTime: 0,
    retry: false,
  });
}

async function createFiscalYear(body: CreateFiscalYearRequest): Promise<FiscalYear> {
  return unwrap(await api.POST('/api/v1/fiscal-years', { body }), 'buat Tahun Fiskal');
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
  return change === 'close'
    ? unwrap(
        await api.POST('/api/v1/fiscal-periods/{fiscalPeriodId}/close', options),
        'tutup Periode Fiskal',
      )
    : unwrap(
        await api.POST('/api/v1/fiscal-periods/{fiscalPeriodId}/reopen', options),
        'buka kembali Periode Fiskal',
      );
}

// Every outcome reloads the list: a success adds the year, and a rejection means the list on
// screen is out of date. /me says from when the books are open, which either may have moved.
export function useCreateFiscalYear() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createFiscalYear,
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.me.all });
      return invalidateEntity(queryClient, 'fiscalYears');
    },
  });
}

// A success changes which periods may change next and, when it closes the last period of a
// Fiscal Year, posts its Closing Entry: the ledger reload covers the list as well. A rejection
// means the list on screen is out of date.
export function useTransitionFiscalPeriod() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: transitionFiscalPeriod,
    onSuccess: () => invalidateLedger(queryClient),
    onError: () => invalidateEntity(queryClient, 'fiscalYears'),
    // From when the books are open, which every date is checked against.
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.me.all }),
  });
}
