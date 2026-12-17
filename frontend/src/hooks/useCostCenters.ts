import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  api,
  type CostCenter,
  type CostCenterPage,
  type CreateCostCenterRequest,
  type UpdateCostCenterRequest,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';
import { type StatusSearch, recordListQuery } from '../lib/recordSearch';
import type { MasterRecordApi } from './useMasterRecords';

async function fetchCostCenters(search: StatusSearch): Promise<CostCenterPage> {
  return unwrap(
    await api.GET('/api/v1/cost-centers', { params: { query: recordListQuery(search) } }),
    'daftar Pusat Biaya',
  );
}

// The previous page stays on screen while the next one loads, so the table does not flash.
export function useCostCenters(search: StatusSearch) {
  return useQuery({
    queryKey: queryKeys.costCenters.list(search),
    queryFn: () => fetchCostCenters(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export const costCenterApi: MasterRecordApi<
  CostCenter,
  CreateCostCenterRequest,
  Omit<UpdateCostCenterRequest, 'version'>
> = {
  async create(body) {
    return unwrap(await api.POST('/api/v1/cost-centers', { body }), 'tambah Pusat Biaya');
  },
  async update(id, body) {
    return unwrap(
      await api.PUT('/api/v1/cost-centers/{costCenterId}', {
        params: { path: { costCenterId: id } },
        body,
      }),
      'ubah Pusat Biaya',
    );
  },
};
