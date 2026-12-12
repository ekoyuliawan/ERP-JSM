import { useMutation } from '@tanstack/react-query';

import { api } from '../lib/api/client';
import { failureOf } from '../lib/api/errors';
import { filenameOf, saveFile } from '../lib/download';
import type {
  BalanceSheetQuery,
  GeneralLedgerFilter,
  ProfitAndLossQuery,
  TrialBalanceQuery,
} from '../lib/reportSearch';

/** An exported report, named as the server names it. */
export interface ReportFile {
  blob: Blob;
  filename: string;
}

/** The file of an export answer, or the failure the UI reacts to. */
function reportFile(
  {
    data,
    error,
    response,
  }: { data?: Blob; error?: Parameters<typeof failureOf>[1]; response: Response },
  fallback: string,
): ReportFile {
  if (data !== undefined) {
    return {
      blob: data,
      filename: filenameOf(response.headers.get('Content-Disposition'), fallback),
    };
  }
  throw failureOf(response, error, `ekspor ${fallback}`);
}

export async function exportTrialBalance(query: TrialBalanceQuery): Promise<ReportFile> {
  return reportFile(
    await api.GET('/api/v1/reports/trial-balance/export', { params: { query }, parseAs: 'blob' }),
    'Neraca-Saldo.xlsx',
  );
}

export async function exportGeneralLedger(query: GeneralLedgerFilter): Promise<ReportFile> {
  return reportFile(
    await api.GET('/api/v1/reports/general-ledger/export', { params: { query }, parseAs: 'blob' }),
    'Buku-Besar.xlsx',
  );
}

export async function exportProfitAndLoss(query: ProfitAndLossQuery): Promise<ReportFile> {
  return reportFile(
    await api.GET('/api/v1/reports/profit-and-loss/export', { params: { query }, parseAs: 'blob' }),
    'Laporan-Laba-Rugi.xlsx',
  );
}

export async function exportBalanceSheet(query: BalanceSheetQuery): Promise<ReportFile> {
  return reportFile(
    await api.GET('/api/v1/reports/balance-sheet/export', { params: { query }, parseAs: 'blob' }),
    'Neraca.xlsx',
  );
}

/** Downloads what download fetches, saved under the server's filename. */
export function useExcelExport(download: () => Promise<ReportFile>) {
  return useMutation({
    mutationFn: download,
    onSuccess: ({ blob, filename }) => {
      saveFile(blob, filename);
    },
  });
}
