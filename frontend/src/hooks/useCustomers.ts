import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  api,
  type CreateCustomerRequest,
  type Customer,
  type CustomerFormOptions,
  type CustomerPage,
  type UpdateCustomerRequest,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';
import { type StatusAndTextSearch, recordListQuery } from '../lib/recordSearch';
import type { MasterRecordApi } from './useMasterRecords';

async function fetchCustomers(search: StatusAndTextSearch): Promise<CustomerPage> {
  return unwrap(
    await api.GET('/api/v1/customers', { params: { query: recordListQuery(search) } }),
    'daftar Pelanggan',
  );
}

// The previous page stays on screen while the next one loads, so the table does not flash.
export function useCustomers(search: StatusAndTextSearch) {
  return useQuery({
    queryKey: queryKeys.customers.list(search),
    queryFn: () => fetchCustomers(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchCustomerFormOptions(): Promise<CustomerFormOptions> {
  return unwrap(await api.GET('/api/v1/customers/form-options'), 'pilihan form Pelanggan');
}

// Saving a Payment Term reloads these choices (lib/queryKeys).
export function useCustomerFormOptions() {
  return useQuery({
    queryKey: queryKeys.customers.formOptions,
    queryFn: fetchCustomerFormOptions,
    retry: false,
  });
}

async function fetchCustomer(id: string): Promise<Customer> {
  return unwrap(
    await api.GET('/api/v1/customers/{customerId}', { params: { path: { customerId: id } } }),
    'Pelanggan',
  );
}

export function customerQuery(id: string) {
  return {
    queryKey: queryKeys.customers.detail(id),
    queryFn: () => fetchCustomer(id),
    retry: false as const,
  };
}

export const customerApi: MasterRecordApi<
  Customer,
  CreateCustomerRequest,
  Omit<UpdateCustomerRequest, 'version'>
> = {
  async create(body) {
    return unwrap(await api.POST('/api/v1/customers', { body }), 'tambah Pelanggan');
  },
  async update(id, body) {
    return unwrap(
      await api.PUT('/api/v1/customers/{customerId}', {
        params: { path: { customerId: id } },
        body,
      }),
      'ubah Pelanggan',
    );
  },
};
