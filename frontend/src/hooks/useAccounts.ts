import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type Account,
  type AccountTreeNode,
  type CreateAccountRequest,
  type ReportLine,
  type UpdateAccountRequest,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { invalidateEntity, queryKeys } from '../lib/queryKeys';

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

async function createAccount(body: CreateAccountRequest): Promise<Account> {
  return unwrap(await api.POST('/api/v1/accounts', { body }), 'tambah Akun');
}

interface AccountUpdate {
  id: string;
  body: UpdateAccountRequest;
}

async function updateAccount({ id, body }: AccountUpdate): Promise<Account> {
  return unwrap(
    await api.PUT('/api/v1/accounts/{accountId}', { params: { path: { accountId: id } }, body }),
    'ubah Akun',
  );
}

// A saved Account can move within the tree, so the whole tree is reloaded. A failed save
// reloads too: after a version conflict the tree must show the newer data and version.
export function useCreateAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createAccount,
    onSettled: () => invalidateEntity(queryClient, 'accounts'),
  });
}

export function useUpdateAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateAccount,
    onSettled: () => invalidateEntity(queryClient, 'accounts'),
  });
}
