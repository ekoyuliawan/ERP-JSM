import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type CreateCustomerRequest,
  type Customer,
  type CustomerPage,
  type UpdateCustomerRequest,
} from '../lib/api/client';
import { failureOf } from '../lib/api/errors';
import { type StatusAndTextSearch, recordListQuery } from '../lib/recordSearch';

const customersQueryKey = ['customers'] as const;

async function fetchCustomers(search: StatusAndTextSearch): Promise<CustomerPage> {
  const { data, error, response } = await api.GET('/api/v1/customers', {
    params: { query: recordListQuery(search) },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'daftar Pelanggan');
}

// The previous page stays on screen while the next one loads, so the table does not flash.
export function useCustomers(search: StatusAndTextSearch) {
  return useQuery({
    queryKey: [...customersQueryKey, search],
    queryFn: () => fetchCustomers(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function createCustomer(body: CreateCustomerRequest): Promise<Customer> {
  const { data, error, response } = await api.POST('/api/v1/customers', { body });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'tambah Pelanggan');
}

interface CustomerUpdate {
  id: string;
  body: UpdateCustomerRequest;
}

async function updateCustomer({ id, body }: CustomerUpdate): Promise<Customer> {
  const { data, error, response } = await api.PUT('/api/v1/customers/{customerId}', {
    params: { path: { customerId: id } },
    body,
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'ubah Pelanggan');
}

// Saving can move a Customer between pages or out of a filter, so every page reloads, also
// after a failure: a version conflict must bring the newer data before the next try.
export function useCreateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createCustomer,
    onSettled: () => queryClient.invalidateQueries({ queryKey: customersQueryKey }),
  });
}

export function useUpdateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateCustomer,
    onSettled: () => queryClient.invalidateQueries({ queryKey: customersQueryKey }),
  });
}
