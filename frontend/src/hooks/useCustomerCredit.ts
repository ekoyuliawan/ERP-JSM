import { useQuery } from '@tanstack/react-query';

import { api, type CustomerCredit } from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { isDate } from '../lib/dates';
import { queryKeys } from '../lib/queryKeys';
import { useAskedAhead } from './useAskedAhead';

async function fetchCustomerCredit(customerId: string, date: string): Promise<CustomerCredit> {
  return unwrap(
    await api.GET('/api/v1/customers/{customerId}/credit', {
      params: { path: { customerId }, query: date === '' ? {} : { date } },
    }),
    'Kredit Pelanggan',
  );
}

/**
 * The Kredit Pelanggan of a Pelanggan, with the payments it came from and those that drew it.
 * Nothing is asked until a Pelanggan is chosen, and a posted or voided payment reloads it
 * (lib/queryKeys). With a `date` (a receipt's), only the sources dated no later count: the credit
 * that receipt can draw, and nothing is asked while that date is empty or no date. Without one, all of
 * it.
 */
export function useCustomerCredit(customerId: string, date?: string) {
  const askedAhead = useAskedAhead();
  return useQuery({
    ...askedAhead,
    queryKey: queryKeys.customers.creditOf(customerId, date ?? ''),
    queryFn: () => fetchCustomerCredit(customerId, date ?? ''),
    enabled: customerId !== '' && (date === undefined || isDate(date)),
    retry: false,
  });
}
