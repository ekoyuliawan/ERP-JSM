import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type CreateCustomerRequest,
  type Customer,
  type CustomerPage,
  type UpdateCustomerRequest,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { invalidateEntity, queryKeys } from '../lib/queryKeys';
import { type StatusAndTextSearch, recordListQuery } from '../lib/recordSearch';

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

async function createCustomer(body: CreateCustomerRequest): Promise<Customer> {
  return unwrap(await api.POST('/api/v1/customers', { body }), 'tambah Pelanggan');
}

interface CustomerUpdate {
  id: string;
  body: UpdateCustomerRequest;
}

async function updateCustomer({ id, body }: CustomerUpdate): Promise<Customer> {
  return unwrap(
    await api.PUT('/api/v1/customers/{customerId}', {
      params: { path: { customerId: id } },
      body,
    }),
    'ubah Pelanggan',
  );
}

// Saving can move a Customer between pages or out of a filter, so every page reloads, also
// after a failure: a version conflict must bring the newer data before the next try.
export function useCreateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createCustomer,
    onSettled: () => invalidateEntity(queryClient, 'customers'),
  });
}

export function useUpdateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateCustomer,
    onSettled: () => invalidateEntity(queryClient, 'customers'),
  });
}
