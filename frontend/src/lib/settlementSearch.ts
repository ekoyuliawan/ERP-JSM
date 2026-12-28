import { z } from 'zod';

import type { SettlementStatus } from './api/client';

export const settlementStatuses = [
  'UNPAID',
  'PARTIAL',
  'PAID',
] as const satisfies readonly SettlementStatus[];

/** The URL keeps the Pelunasan filter of a list; "" lifts it. */
export const settlementSearchParam = z
  .enum(['', ...settlementStatuses])
  .default('')
  .catch('');

export function isSettlementStatus(value: string): value is SettlementStatus {
  return settlementStatuses.some((status) => status === value);
}

/** The list query with that filter as the endpoints take it: absent when lifted. */
export function settlementListQuery<Query extends { settlement_status?: string }>({
  settlement_status: chosen,
  ...query
}: Query) {
  return {
    ...query,
    ...(chosen !== undefined && isSettlementStatus(chosen) ? { settlement_status: chosen } : {}),
  };
}
