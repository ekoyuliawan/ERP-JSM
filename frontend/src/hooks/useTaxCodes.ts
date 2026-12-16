import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type CreateTaxCodeRequest,
  type TaxCode,
  type TaxCodePage,
  type UpdateTaxCodeRequest,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { invalidateEntity, queryKeys } from '../lib/queryKeys';
import { type StatusSearch, recordListQuery } from '../lib/recordSearch';

async function fetchTaxCodes(search: StatusSearch): Promise<TaxCodePage> {
  return unwrap(
    await api.GET('/api/v1/tax-codes', { params: { query: recordListQuery(search) } }),
    'daftar Kode Pajak',
  );
}

// The previous page stays on screen while the next one loads, so the table does not flash.
export function useTaxCodes(search: StatusSearch) {
  return useQuery({
    queryKey: queryKeys.taxCodes.list(search),
    queryFn: () => fetchTaxCodes(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function createTaxCode(body: CreateTaxCodeRequest): Promise<TaxCode> {
  return unwrap(await api.POST('/api/v1/tax-codes', { body }), 'tambah Kode Pajak');
}

interface TaxCodeUpdate {
  id: string;
  body: UpdateTaxCodeRequest;
}

async function updateTaxCode({ id, body }: TaxCodeUpdate): Promise<TaxCode> {
  return unwrap(
    await api.PUT('/api/v1/tax-codes/{taxCodeId}', { params: { path: { taxCodeId: id } }, body }),
    'ubah Kode Pajak',
  );
}

// Saving can move a Tax Code between pages or out of a filter, so every page reloads, also
// after a failure: a version conflict must bring the newer data before the next try.
export function useCreateTaxCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createTaxCode,
    onSettled: () => invalidateEntity(queryClient, 'taxCodes'),
  });
}

export function useUpdateTaxCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateTaxCode,
    onSettled: () => invalidateEntity(queryClient, 'taxCodes'),
  });
}
