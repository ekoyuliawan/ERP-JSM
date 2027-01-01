import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  api,
  type CashAccount,
  type CashAccountFormOptions,
  type CashAccountPage,
  type CreateCashAccountRequest,
  type UpdateCashAccountRequest,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';
import { type StatusSearch, recordListQuery } from '../lib/recordSearch';
import type { MasterRecordApi } from './useMasterRecords';

async function fetchCashAccounts(search: StatusSearch): Promise<CashAccountPage> {
  return unwrap(
    await api.GET('/api/v1/cash-accounts', { params: { query: recordListQuery(search) } }),
    'daftar Rekening Kas/Bank',
  );
}

// The previous page stays on screen while the next one loads, so the table does not flash.
export function useCashAccounts(search: StatusSearch) {
  return useQuery({
    queryKey: queryKeys.cashAccounts.list(search),
    queryFn: () => fetchCashAccounts(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

// The largest page the API serves, so the few accounts of a company come in one request.
const allPageSize = 200;

async function fetchEveryCashAccount(): Promise<CashAccountPage> {
  const page = async (number: number) =>
    unwrap(
      await api.GET('/api/v1/cash-accounts', {
        params: { query: { page: number, page_size: allPageSize } },
      }),
      'daftar Rekening Kas/Bank',
    );
  const first = await page(1);
  const items = [...first.items];
  for (let number = 2; items.length < first.total; number += 1) {
    const next = await page(number);
    // Accounts added or removed between two requests would otherwise keep this going.
    if (next.items.length === 0) {
      break;
    }
    items.push(...next.items);
  }
  return { ...first, items };
}

/** Every Rekening Kas/Bank, active or not, with its balance today. */
export function useEveryCashAccount({ enabled = true } = {}) {
  return useQuery({
    enabled,
    // Under the lists, so a Posting or Void reloads it (lib/queryKeys).
    queryKey: queryKeys.cashAccounts.list('every'),
    queryFn: fetchEveryCashAccount,
    retry: false,
  });
}

async function fetchCashAccountFormOptions(): Promise<CashAccountFormOptions> {
  return unwrap(
    await api.GET('/api/v1/cash-accounts/form-options'),
    'pilihan form Rekening Kas/Bank',
  );
}

// Saving an Account reloads these choices (lib/queryKeys).
export function useCashAccountFormOptions() {
  return useQuery({
    queryKey: queryKeys.cashAccounts.formOptions,
    queryFn: fetchCashAccountFormOptions,
    retry: false,
  });
}

export const cashAccountApi: MasterRecordApi<
  CashAccount,
  CreateCashAccountRequest,
  Omit<UpdateCashAccountRequest, 'version'>
> = {
  async create(body) {
    return unwrap(await api.POST('/api/v1/cash-accounts', { body }), 'tambah Rekening Kas/Bank');
  },
  async update(id, body) {
    return unwrap(
      await api.PUT('/api/v1/cash-accounts/{cashAccountId}', {
        params: { path: { cashAccountId: id } },
        body,
      }),
      'ubah Rekening Kas/Bank',
    );
  },
};
