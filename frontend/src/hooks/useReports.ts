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
import { LedgerChangedError, ReceivableSubledgerMismatchError, unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';
import { generalLedgerPrintLimit, generalLedgerPrintPageSize } from '../lib/reportSearch';
import type {
  BalanceSheetQuery,
  CashFlowQuery,
  VATReportQuery,
  GeneralLedgerFilter,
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

/**
 * The whole range for paper, its pages collected one after another. A posting while they are
 * collected moves the count or the closing balance: it is collected once more, then given up, since
 * lines of two states of the ledger must not share a sheet. A range past the print limit comes back
 * with its first page only.
 */
async function collectGeneralLedger(filter: GeneralLedgerFilter): Promise<GeneralLedger> {
  const fetchPage = (page: number) =>
    fetchGeneralLedger({ ...filter, page, page_size: generalLedgerPrintPageSize });
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const first = await fetchPage(1);
    if (first.total > generalLedgerPrintLimit) {
      return first;
    }
    const items = [...first.items];
    for (let page = 2; items.length < first.total; page += 1) {
      const next = await fetchPage(page);
      if (next.total !== first.total || !sameBalance(next, first) || next.items.length === 0) {
        break;
      }
      items.push(...next.items);
    }
    if (items.length === first.total) {
      return { ...first, items };
    }
  }
  throw new LedgerChangedError();
}

function sameBalance(one: GeneralLedger, other: GeneralLedger): boolean {
  return (
    one.closing_balance.amount === other.closing_balance.amount &&
    one.closing_balance.side === other.closing_balance.side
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

/**
 * The lines a printed Buku Besar holds, as they stood when its view opened: nothing loads them
 * again behind the User's back while they print.
 */
export function useWholeGeneralLedger(filter: GeneralLedgerFilter, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.generalLedger.list({ ...filter, whole: true }),
    queryFn: () => collectGeneralLedger(filter),
    enabled,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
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

export function usePayablesAging(query: PayablesAgingQuery, { enabled = true } = {}) {
  return useQuery({
    enabled,
    queryKey: queryKeys.payablesAging.list(query),
    queryFn: () => fetchPayablesAging(query),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useReceivablesAging(query: ReceivablesAgingQuery, { enabled = true } = {}) {
  return useQuery({
    enabled,
    queryKey: queryKeys.receivablesAging.list(query),
    queryFn: () => fetchReceivablesAging(query),
    placeholderData: keepPreviousData,
    retry: false,
  });
}
