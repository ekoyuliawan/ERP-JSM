import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  api,
  type GeneralLedger,
  type BalanceSheet,
  type GeneralLedgerOptions,
  type ProfitAndLoss,
  type TrialBalance,
} from '../lib/api/client';
import { failureOf } from '../lib/api/errors';
import type {
  BalanceSheetQuery,
  GeneralLedgerQuery,
  ProfitAndLossQuery,
  TrialBalanceQuery,
} from '../lib/reportSearch';

// Reports read the ledger, which posting changes, so they sit apart from other caches.
const reportsQueryKey = ['reports'] as const;

async function fetchGeneralLedger(query: GeneralLedgerQuery): Promise<GeneralLedger> {
  const { data, error, response } = await api.GET('/api/v1/reports/general-ledger', {
    params: { query },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'Buku Besar');
}

async function fetchGeneralLedgerOptions(): Promise<GeneralLedgerOptions> {
  const { data, error, response } = await api.GET('/api/v1/reports/general-ledger/options');
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'pilihan Buku Besar');
}

async function fetchTrialBalance(query: TrialBalanceQuery): Promise<TrialBalance> {
  const { data, error, response } = await api.GET('/api/v1/reports/trial-balance', {
    params: { query },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'Neraca Saldo');
}

// The previous page stays on screen while the next one loads, so the table does not flash.
// A query the server would reject (no Account, an inverted range) is not sent at all.
export function useGeneralLedger(query: GeneralLedgerQuery, enabled: boolean) {
  return useQuery({
    queryKey: [...reportsQueryKey, 'general-ledger', query],
    queryFn: () => fetchGeneralLedger(query),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useGeneralLedgerOptions() {
  return useQuery({
    queryKey: [...reportsQueryKey, 'general-ledger-options'],
    queryFn: fetchGeneralLedgerOptions,
    retry: false,
  });
}

export function useTrialBalance(query: TrialBalanceQuery, enabled: boolean) {
  return useQuery({
    queryKey: [...reportsQueryKey, 'trial-balance', query],
    queryFn: () => fetchTrialBalance(query),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchProfitAndLoss(query: ProfitAndLossQuery): Promise<ProfitAndLoss> {
  const { data, error, response } = await api.GET('/api/v1/reports/profit-and-loss', {
    params: { query },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'Laporan Laba Rugi');
}

export function useProfitAndLoss(query: ProfitAndLossQuery, enabled: boolean) {
  return useQuery({
    queryKey: [...reportsQueryKey, 'profit-and-loss', query],
    queryFn: () => fetchProfitAndLoss(query),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchBalanceSheet(query: BalanceSheetQuery): Promise<BalanceSheet> {
  const { data, error, response } = await api.GET('/api/v1/reports/balance-sheet', {
    params: { query },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'Neraca');
}

export function useBalanceSheet(query: BalanceSheetQuery) {
  return useQuery({
    queryKey: [...reportsQueryKey, 'balance-sheet', query],
    queryFn: () => fetchBalanceSheet(query),
    placeholderData: keepPreviousData,
    retry: false,
  });
}
