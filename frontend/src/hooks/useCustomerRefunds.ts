import { useQuery } from '@tanstack/react-query';

import {
  api,
  type CustomerRefund,
  type CustomerRefundFilterOptions,
  type CustomerRefundFormOptions,
  type CustomerRefundInput,
  type CustomerRefundPage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import type { CustomerRefundSearch } from '../lib/customerRefundSearch';
import { documentListQuery } from '../lib/documentSearch';
import { queryKeys } from '../lib/queryKeys';

/** One page of the list, for the document list module. */
export async function fetchCustomerRefunds(
  search: CustomerRefundSearch,
): Promise<CustomerRefundPage> {
  return unwrap(
    await api.GET('/api/v1/customer-refunds', { params: { query: documentListQuery(search) } }),
    'daftar Pengembalian Dana Pelanggan',
  );
}

/** The form endpoints of Pengembalian Dana Pelanggan, for the document form module. */
export const customerRefundFormApi = {
  fetchOptions: async (): Promise<CustomerRefundFormOptions> => {
    return unwrap(
      await api.GET('/api/v1/customer-refunds/form-options'),
      'pilihan Pengembalian Dana Pelanggan',
    );
  },
  create: async (body: CustomerRefundInput): Promise<CustomerRefund> => {
    return unwrap(
      await api.POST('/api/v1/customer-refunds', { body }),
      'simpan Pengembalian Dana Pelanggan',
    );
  },
  update: async ({
    id,
    version,
    body,
  }: DocumentUpdate<CustomerRefundInput>): Promise<CustomerRefund> => {
    return unwrap(
      await api.PUT('/api/v1/customer-refunds/{customerRefundId}', {
        params: { path: { customerRefundId: id } },
        body: { ...body, version },
      }),
      'simpan Pengembalian Dana Pelanggan',
    );
  },
};

async function fetchFilterOptions(): Promise<CustomerRefundFilterOptions> {
  return unwrap(
    await api.GET('/api/v1/customer-refunds/filter-options'),
    'pilihan filter Pengembalian Dana Pelanggan',
  );
}

/** The Pelanggan and Rekening Kas/Bank the list can be narrowed to: every one, inactive too. */
export function useCustomerRefundFilterOptions() {
  return useQuery({
    queryKey: queryKeys.customerRefunds.filterOptions,
    queryFn: fetchFilterOptions,
    retry: false,
  });
}
