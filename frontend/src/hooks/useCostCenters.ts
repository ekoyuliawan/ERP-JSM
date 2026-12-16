import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type CostCenter,
  type CostCenterPage,
  type CreateCostCenterRequest,
  type UpdateCostCenterRequest,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { invalidateEntity, queryKeys } from '../lib/queryKeys';
import { type StatusSearch, recordListQuery } from '../lib/recordSearch';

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

async function createCostCenter(body: CreateCostCenterRequest): Promise<CostCenter> {
  return unwrap(await api.POST('/api/v1/cost-centers', { body }), 'tambah Pusat Biaya');
}

interface CostCenterUpdate {
  id: string;
  body: UpdateCostCenterRequest;
}

async function updateCostCenter({ id, body }: CostCenterUpdate): Promise<CostCenter> {
  return unwrap(
    await api.PUT('/api/v1/cost-centers/{costCenterId}', {
      params: { path: { costCenterId: id } },
      body,
    }),
    'ubah Pusat Biaya',
  );
}

// Saving can move a Cost Center between pages or out of a filter, so every page reloads.
// A failed save reloads too: after a version conflict the list must show the newer data,
// or reopening the dialog would send the same stale version again.
export function useCreateCostCenter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createCostCenter,
    onSettled: () => invalidateEntity(queryClient, 'costCenters'),
  });
}

export function useUpdateCostCenter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateCostCenter,
    onSettled: () => invalidateEntity(queryClient, 'costCenters'),
  });
}
