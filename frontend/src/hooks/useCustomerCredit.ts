import { useQuery } from '@tanstack/react-query';

import { api, type CustomerCredit } from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';

async function fetchCustomerCredit(customerId: string): Promise<CustomerCredit> {
  return unwrap(
    await api.GET('/api/v1/customers/{customerId}/credit', {
      params: { path: { customerId } },
    }),
    'Kredit Pelanggan',
  );
}

/**
 * The Kredit Pelanggan of a Pelanggan, with the payments it came from and those that drew it.
 * Nothing is asked until a Pelanggan is chosen, and a posted or voided payment reloads it
 * (lib/queryKeys).
 */
export function useCustomerCredit(customerId: string) {
  return useQuery({
    queryKey: queryKeys.customers.creditOf(customerId),
    queryFn: () => fetchCustomerCredit(customerId),
    enabled: customerId !== '',
    retry: false,
  });
}
