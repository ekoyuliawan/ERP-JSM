import { useMutation } from '@tanstack/react-query';

import { api } from '../lib/api/client';
import { type ApiResult, unwrap } from '../lib/api/errors';
import { filenameOf, saveFile } from '../lib/download';
import type {
  BalanceSheetQuery,
  CashFlowQuery,
  VATReportQuery,
  GeneralLedgerFilter,
  ProfitAndLossQuery,
  PayablesAgingQuery,
  ReceivablesAgingQuery,
  TrialBalanceQuery,
} from '../lib/reportSearch';
import type { VendorWithholdingFilterQuery } from '../lib/vendorWithholdingSearch';
import type { UnreceivedWithholdingCertificatesQuery } from '../lib/withholdingCertificateSearch';

/** An exported report, named as the server names it. */
export interface ReportFile {
  blob: Blob;
  filename: string;
}

/** The file of an export answer, or the failure the UI reacts to. */
function reportFile(result: ApiResult<Blob>, fallback: string): ReportFile {
  return {
    blob: unwrap(result, `ekspor ${fallback}`),
    filename: filenameOf(result.response.headers.get('Content-Disposition'), fallback),
  };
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

export async function exportCashFlow(query: CashFlowQuery): Promise<ReportFile> {
  return reportFile(
    await api.GET('/api/v1/reports/cash-flow/export', { params: { query }, parseAs: 'blob' }),
    'Laporan-Arus-Kas.xlsx',
  );
}

export async function exportVATReport(query: VATReportQuery): Promise<ReportFile> {
  return reportFile(
    await api.GET('/api/v1/reports/vat/export', { params: { query }, parseAs: 'blob' }),
    'Laporan-PPN.xlsx',
  );
}

export async function exportBalanceSheet(query: BalanceSheetQuery): Promise<ReportFile> {
  return reportFile(
    await api.GET('/api/v1/reports/balance-sheet/export', { params: { query }, parseAs: 'blob' }),
    'Neraca.xlsx',
  );
}

export async function exportReceivablesAging(query: ReceivablesAgingQuery): Promise<ReportFile> {
  return reportFile(
    await api.GET('/api/v1/reports/receivables-aging/export', {
      params: { query },
      parseAs: 'blob',
    }),
    'Umur-Piutang.xlsx',
  );
}

export async function exportPayablesAging(query: PayablesAgingQuery): Promise<ReportFile> {
  return reportFile(
    await api.GET('/api/v1/reports/payables-aging/export', {
      params: { query },
      parseAs: 'blob',
    }),
    'Umur-Utang.xlsx',
  );
}

export async function exportVendorWithholdings(
  query: VendorWithholdingFilterQuery,
): Promise<ReportFile> {
  return reportFile(
    await api.GET('/api/v1/reports/vendor-withholding-certificates/export', {
      params: { query },
      parseAs: 'blob',
    }),
    'Bukti-Potong-Vendor.xlsx',
  );
}

export async function exportUnreceivedWithholdingCertificates(
  query: UnreceivedWithholdingCertificatesQuery,
): Promise<ReportFile> {
  return reportFile(
    await api.GET('/api/v1/reports/unreceived-withholding-certificates/export', {
      params: { query },
      parseAs: 'blob',
    }),
    'Bukti-Potong-Belum-Diterima.xlsx',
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
