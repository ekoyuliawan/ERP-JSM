import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  api,
  type CreateTaxCodeRequest,
  type TaxCode,
  type TaxCodePage,
  type UpdateTaxCodeRequest,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';
import { type StatusSearch, recordListQuery } from '../lib/recordSearch';
import type { MasterRecordApi } from './useMasterRecords';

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

export const taxCodeApi: MasterRecordApi<
  TaxCode,
  CreateTaxCodeRequest,
  Omit<UpdateTaxCodeRequest, 'version'>
> = {
  async create(body) {
    return unwrap(await api.POST('/api/v1/tax-codes', { body }), 'tambah Kode Pajak');
  },
  async update(id, body) {
    return unwrap(
      await api.PUT('/api/v1/tax-codes/{taxCodeId}', { params: { path: { taxCodeId: id } }, body }),
      'ubah Kode Pajak',
    );
  },
};
