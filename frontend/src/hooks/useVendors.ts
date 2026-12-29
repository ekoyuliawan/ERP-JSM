import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  api,
  type CreateVendorRequest,
  type UpdateVendorRequest,
  type Vendor,
  type VendorFormOptions,
  type VendorPage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';
import { type StatusAndTextSearch, recordListQuery } from '../lib/recordSearch';
import type { MasterRecordApi } from './useMasterRecords';

async function fetchVendors(search: StatusAndTextSearch): Promise<VendorPage> {
  return unwrap(
    await api.GET('/api/v1/vendors', { params: { query: recordListQuery(search) } }),
    'daftar Vendor',
  );
}

// The previous page stays on screen while the next one loads, so the table does not flash.
export function useVendors(search: StatusAndTextSearch) {
  return useQuery({
    queryKey: queryKeys.vendors.list(search),
    queryFn: () => fetchVendors(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchVendorFormOptions(): Promise<VendorFormOptions> {
  return unwrap(await api.GET('/api/v1/vendors/form-options'), 'pilihan form Vendor');
}

// Saving a Payment Term reloads these choices (lib/queryKeys).
export function useVendorFormOptions() {
  return useQuery({
    queryKey: queryKeys.vendors.formOptions,
    queryFn: fetchVendorFormOptions,
    retry: false,
  });
}

async function fetchVendor(id: string): Promise<Vendor> {
  return unwrap(
    await api.GET('/api/v1/vendors/{vendorId}', { params: { path: { vendorId: id } } }),
    'Vendor',
  );
}

export function vendorQuery(id: string) {
  return {
    queryKey: queryKeys.vendors.detail(id),
    queryFn: () => fetchVendor(id),
    retry: false as const,
  };
}

export const vendorApi: MasterRecordApi<
  Vendor,
  CreateVendorRequest,
  Omit<UpdateVendorRequest, 'version'>
> = {
  async create(body) {
    return unwrap(await api.POST('/api/v1/vendors', { body }), 'tambah Vendor');
  },
  async update(id, body) {
    return unwrap(
      await api.PUT('/api/v1/vendors/{vendorId}', { params: { path: { vendorId: id } }, body }),
      'ubah Vendor',
    );
  },
};
