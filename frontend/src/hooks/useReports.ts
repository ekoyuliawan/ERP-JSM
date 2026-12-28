import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  api,
  type GeneralLedger,
  type BalanceSheet,
  type CashFlow,
  type VATReport,
  type GeneralLedgerOptions,
  type ProfitAndLoss,
  type PayablesAging,
  type ReceivablesAging,
  type TrialBalance,
} from '../lib/api/client';
import { ReceivableSubledgerMismatchError, unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';
import type {
  BalanceSheetQuery,
  CashFlowQuery,
  VATReportQuery,
  GeneralLedgerQuery,
  ProfitAndLossQuery,
  PayablesAgingQuery,
  ReceivablesAgingQuery,
  TrialBalanceQuery,
} from '../lib/reportSearch';

/** Reloaded whenever the ledger moves (invalidateLedger in lib/queryKeys). */
async function fetchGeneralLedger(query: GeneralLedgerQuery): Promise<GeneralLedger> {
  return unwrap(
    await api.GET('/api/v1/reports/general-ledger', { params: { query } }),
    'Buku Besar',
  );
}

async function fetchGeneralLedgerOptions(): Promise<GeneralLedgerOptions> {
  return unwrap(await api.GET('/api/v1/reports/general-ledger/options'), 'pilihan Buku Besar');
}

async function fetchTrialBalance(query: TrialBalanceQuery): Promise<TrialBalance> {
  return unwrap(
    await api.GET('/api/v1/reports/trial-balance', { params: { query } }),
    'Neraca Saldo',
  );
}

// The previous page stays on screen while the next one loads, so the table does not flash.
// A query the server would reject (no Account, an inverted range) is not sent at all.
export function useGeneralLedger(query: GeneralLedgerQuery, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.generalLedger.list(query),
    queryFn: () => fetchGeneralLedger(query),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useGeneralLedgerOptions() {
  return useQuery({
    queryKey: queryKeys.generalLedger.filterOptions,
    queryFn: fetchGeneralLedgerOptions,
    retry: false,
  });
}

export function useTrialBalance(query: TrialBalanceQuery, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.trialBalance.list(query),
    queryFn: () => fetchTrialBalance(query),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchProfitAndLoss(query: ProfitAndLossQuery): Promise<ProfitAndLoss> {
  return unwrap(
    await api.GET('/api/v1/reports/profit-and-loss', { params: { query } }),
    'Laporan Laba Rugi',
  );
}

export function useProfitAndLoss(query: ProfitAndLossQuery, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.profitAndLoss.list(query),
    queryFn: () => fetchProfitAndLoss(query),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchCashFlow(query: CashFlowQuery): Promise<CashFlow> {
  return unwrap(await api.GET('/api/v1/reports/cash-flow', { params: { query } }), 'Arus Kas');
}

export function useCashFlow(query: CashFlowQuery, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.cashFlow.list(query),
    queryFn: () => fetchCashFlow(query),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchVATReport(query: VATReportQuery): Promise<VATReport> {
  return unwrap(await api.GET('/api/v1/reports/vat', { params: { query } }), 'Laporan PPN');
}

export function useVATReport(query: VATReportQuery) {
  return useQuery({
    queryKey: queryKeys.vatReport.list(query),
    queryFn: () => fetchVATReport(query),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchBalanceSheet(query: BalanceSheetQuery): Promise<BalanceSheet> {
  return unwrap(await api.GET('/api/v1/reports/balance-sheet', { params: { query } }), 'Neraca');
}

export function useBalanceSheet(query: BalanceSheetQuery) {
  const report = useQuery({
    queryKey: queryKeys.balanceSheet.list(query),
    queryFn: () => fetchBalanceSheet(query),
    placeholderData: keepPreviousData,
    retry: false,
  });
  // Books that disagree take the figures already loaded off the page too.
  const data = report.error instanceof ReceivableSubledgerMismatchError ? undefined : report.data;
  return {
    data,
    error: report.error,
    errorUpdateCount: report.errorUpdateCount,
    errorUpdatedAt: report.errorUpdatedAt,
    isPlaceholderData: report.isPlaceholderData,
    isFetching: report.isFetching,
    refetch: report.refetch,
  };
}

async function fetchReceivablesAging(query: ReceivablesAgingQuery): Promise<ReceivablesAging> {
  return unwrap(
    await api.GET('/api/v1/reports/receivables-aging', { params: { query } }),
    'Umur Piutang',
  );
}

async function fetchPayablesAging(query: PayablesAgingQuery): Promise<PayablesAging> {
  return unwrap(
    await api.GET('/api/v1/reports/payables-aging', { params: { query } }),
    'Umur Utang',
  );
}

export function usePayablesAging(query: PayablesAgingQuery) {
  return useQuery({
    queryKey: queryKeys.payablesAging.list(query),
    queryFn: () => fetchPayablesAging(query),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useReceivablesAging(query: ReceivablesAgingQuery) {
  return useQuery({
    queryKey: queryKeys.receivablesAging.list(query),
    queryFn: () => fetchReceivablesAging(query),
    placeholderData: keepPreviousData,
    retry: false,
  });
}
