import { useQuery } from '@tanstack/react-query';

import { api } from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';

export type DebtQueue = 'OPEN' | 'OVERDUE';

/** How many documents a queue of one party's holds, and what is still owed on them. */
export interface Debt {
  count: number;
  outstanding: string;
  /** Of its rows; a queue with none has nothing to say it. */
  minorUnit: number | undefined;
}

async function debtOf(party: 'customer' | 'vendor', id: string, queue: DebtQueue): Promise<Debt> {
  // One row is enough: the answer carries the count and the sum of all of them.
  const query = { queue, page_size: 1 };
  const page =
    party === 'customer'
      ? unwrap(
          await api.GET('/api/v1/sales-invoices', {
            params: { query: { ...query, customer_id: id } },
          }),
          'daftar Faktur Penjualan',
        )
      : unwrap(
          await api.GET('/api/v1/ap-bills', { params: { query: { ...query, vendor_id: id } } }),
          'daftar Tagihan Vendor',
        );
  return {
    count: page.total,
    outstanding: page.summary.posted.outstanding,
    minorUnit: page.items[0]?.currency.minor_unit,
  };
}

/**
 * What a Pelanggan still owes on their Faktur Penjualan, or a Vendor is still owed on their
 * Tagihan: the very sums at the foot of the list each figure opens (#538). Its key sits under the
 * list's, so a Posting, a payment or a Void reloads it.
 */
export function usePartyDebt(party: 'customer' | 'vendor', id: string, queue: DebtQueue) {
  const keys = party === 'customer' ? queryKeys.salesInvoices : queryKeys.apBills;
  return useQuery({
    queryKey: keys.list(`debt-${queue}-${id}`),
    queryFn: () => debtOf(party, id, queue),
    retry: false,
  });
}

/**
 * The decimals of the Currency for a Vendor none of whose queues has a row to say them: of any
 * Tagihan, since the browser does not work them out itself (ADR 0009). Undefined while it loads
 * and where there is no Tagihan at all.
 */
export function useBillMinorUnit(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.apBills.list('minor-unit'),
    queryFn: async () => {
      const page = unwrap(
        await api.GET('/api/v1/ap-bills', { params: { query: { page_size: 1 } } }),
        'daftar Tagihan Vendor',
      );
      // Null, as a query may not answer undefined.
      return page.items[0]?.currency.minor_unit ?? null;
    },
    enabled,
    retry: false,
    select: (unit) => unit ?? undefined,
  });
}
