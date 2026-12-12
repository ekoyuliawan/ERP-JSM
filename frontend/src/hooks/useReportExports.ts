import { api } from '../lib/api/client';
import { failureOf } from '../lib/api/errors';
import { filenameOf } from '../lib/download';
import type { GeneralLedgerFilter, TrialBalanceQuery } from '../lib/reportSearch';

/** An exported report, named as the server names it. */
export interface ReportFile {
  blob: Blob;
  filename: string;
}

export async function exportTrialBalance(query: TrialBalanceQuery): Promise<ReportFile> {
  const { data, error, response } = await api.GET('/api/v1/reports/trial-balance/export', {
    params: { query },
    parseAs: 'blob',
  });
  if (data !== undefined) {
    return {
      blob: data,
      filename: filenameOf(response.headers.get('Content-Disposition'), 'Neraca-Saldo.xlsx'),
    };
  }
  throw failureOf(response, error, 'ekspor Neraca Saldo');
}

export async function exportGeneralLedger(query: GeneralLedgerFilter): Promise<ReportFile> {
  const { data, error, response } = await api.GET('/api/v1/reports/general-ledger/export', {
    params: { query },
    parseAs: 'blob',
  });
  if (data !== undefined) {
    return {
      blob: data,
      filename: filenameOf(response.headers.get('Content-Disposition'), 'Buku-Besar.xlsx'),
    };
  }
  throw failureOf(response, error, 'ekspor Buku Besar');
}
