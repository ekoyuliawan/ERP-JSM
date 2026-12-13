import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type CreateTaxCodeRequest,
  type TaxCode,
  type TaxCodePage,
  type UpdateTaxCodeRequest,
} from '../lib/api/client';
import { failureOf } from '../lib/api/errors';
import { type StatusSearch, recordListQuery } from '../lib/recordSearch';

const taxCodesQueryKey = ['tax-codes'] as const;

async function fetchTaxCodes(search: StatusSearch): Promise<TaxCodePage> {
  const { data, error, response } = await api.GET('/api/v1/tax-codes', {
    params: { query: recordListQuery(search) },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'daftar Kode Pajak');
}

// The previous page stays on screen while the next one loads, so the table does not flash.
export function useTaxCodes(search: StatusSearch) {
  return useQuery({
    queryKey: [...taxCodesQueryKey, search],
    queryFn: () => fetchTaxCodes(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function createTaxCode(body: CreateTaxCodeRequest): Promise<TaxCode> {
  const { data, error, response } = await api.POST('/api/v1/tax-codes', { body });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'tambah Kode Pajak');
}

interface TaxCodeUpdate {
  id: string;
  body: UpdateTaxCodeRequest;
}

async function updateTaxCode({ id, body }: TaxCodeUpdate): Promise<TaxCode> {
  const { data, error, response } = await api.PUT('/api/v1/tax-codes/{taxCodeId}', {
    params: { path: { taxCodeId: id } },
    body,
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'ubah Kode Pajak');
}

// Saving can move a Tax Code between pages or out of a filter, so every page reloads, also
// after a failure: a version conflict must bring the newer data before the next try.
export function useCreateTaxCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createTaxCode,
    onSettled: () => queryClient.invalidateQueries({ queryKey: taxCodesQueryKey }),
  });
}

export function useUpdateTaxCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateTaxCode,
    onSettled: () => queryClient.invalidateQueries({ queryKey: taxCodesQueryKey }),
  });
}
