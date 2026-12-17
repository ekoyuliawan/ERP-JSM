import { useQuery } from '@tanstack/react-query';

import {
  api,
  type Account,
  type AccountTreeNode,
  type CreateAccountRequest,
  type ReportLine,
  type UpdateAccountRequest,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';
import type { MasterRecordApi } from './useMasterRecords';

interface AccountsFilter {
  // Only Akun Detail without a Report Line, with the headers above them.
  unmapped: boolean;
}

async function fetchAccounts({ unmapped }: AccountsFilter): Promise<AccountTreeNode[]> {
  return unwrap(
    await api.GET('/api/v1/accounts', { params: { query: unmapped ? { unmapped } : {} } }),
    'Bagan Akun',
  ).items;
}

// Every filter shares the accounts key, so a save reloads whichever tree is on screen.
export function useAccounts(filter: AccountsFilter = { unmapped: false }) {
  return useQuery({
    queryKey: queryKeys.accounts.list(filter),
    queryFn: () => fetchAccounts(filter),
    retry: false,
  });
}

async function fetchReportLines(): Promise<ReportLine[]> {
  return unwrap(await api.GET('/api/v1/report-lines'), 'Pos Laporan').items;
}

// The catalog is fixed by the application, so it never goes stale while the app runs.
export function useReportLines() {
  return useQuery({
    queryKey: queryKeys.reportLines.all,
    queryFn: fetchReportLines,
    retry: false,
    staleTime: Infinity,
  });
}

export const accountApi: MasterRecordApi<
  Account,
  CreateAccountRequest,
  Omit<UpdateAccountRequest, 'version'>
> = {
  async create(body) {
    return unwrap(await api.POST('/api/v1/accounts', { body }), 'tambah Akun');
  },
  async update(id, body) {
    return unwrap(
      await api.PUT('/api/v1/accounts/{accountId}', { params: { path: { accountId: id } }, body }),
      'ubah Akun',
    );
  },
};
