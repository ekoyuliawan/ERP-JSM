import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type CostCenter,
  type CostCenterPage,
  type CreateCostCenterRequest,
  type UpdateCostCenterRequest,
} from '../lib/api/client';
import { failureOf } from '../lib/api/errors';
import { type CostCenterSearch, listQuery } from '../lib/costCenterSearch';

const costCentersQueryKey = ['cost-centers'] as const;

async function fetchCostCenters(search: CostCenterSearch): Promise<CostCenterPage> {
  const { data, error, response } = await api.GET('/api/v1/cost-centers', {
    params: { query: listQuery(search) },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'daftar Pusat Biaya');
}

// The previous page stays on screen while the next one loads, so the table does not flash.
export function useCostCenters(search: CostCenterSearch) {
  return useQuery({
    queryKey: [...costCentersQueryKey, search],
    queryFn: () => fetchCostCenters(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function createCostCenter(body: CreateCostCenterRequest): Promise<CostCenter> {
  const { data, error, response } = await api.POST('/api/v1/cost-centers', { body });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'tambah Pusat Biaya');
}

interface CostCenterUpdate {
  id: string;
  body: UpdateCostCenterRequest;
}

async function updateCostCenter({ id, body }: CostCenterUpdate): Promise<CostCenter> {
  const { data, error, response } = await api.PUT('/api/v1/cost-centers/{costCenterId}', {
    params: { path: { costCenterId: id } },
    body,
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'ubah Pusat Biaya');
}

// Saving can move a Cost Center between pages or out of a filter, so every page reloads.
// A failed save reloads too: after a version conflict the list must show the newer data,
// or reopening the dialog would send the same stale version again.
export function useCreateCostCenter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createCostCenter,
    onSettled: () => queryClient.invalidateQueries({ queryKey: costCentersQueryKey }),
  });
}

export function useUpdateCostCenter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateCostCenter,
    onSettled: () => queryClient.invalidateQueries({ queryKey: costCentersQueryKey }),
  });
}
