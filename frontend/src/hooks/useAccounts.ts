import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type Account,
  type AccountTreeNode,
  type CreateAccountRequest,
  type ReportLine,
  type UpdateAccountRequest,
} from '../lib/api/client';
import { failureOf } from '../lib/api/errors';

const accountsQueryKey = ['accounts'] as const;

interface AccountsFilter {
  // Only Akun Detail without a Report Line, with the headers above them.
  unmapped: boolean;
}

async function fetchAccounts({ unmapped }: AccountsFilter): Promise<AccountTreeNode[]> {
  const { data, error, response } = await api.GET('/api/v1/accounts', {
    params: { query: unmapped ? { unmapped } : {} },
  });
  if (data !== undefined) {
    return data.items;
  }
  throw failureOf(response, error, 'Bagan Akun');
}

// Every filter shares the accounts key, so a save reloads whichever tree is on screen.
export function useAccounts(filter: AccountsFilter = { unmapped: false }) {
  return useQuery({
    queryKey: [...accountsQueryKey, filter],
    queryFn: () => fetchAccounts(filter),
    retry: false,
  });
}

async function fetchReportLines(): Promise<ReportLine[]> {
  const { data, error, response } = await api.GET('/api/v1/report-lines');
  if (data !== undefined) {
    return data.items;
  }
  throw failureOf(response, error, 'Pos Laporan');
}

// The catalog is fixed by the application, so it never goes stale while the app runs.
export function useReportLines() {
  return useQuery({
    queryKey: ['report-lines'],
    queryFn: fetchReportLines,
    retry: false,
    staleTime: Infinity,
  });
}

async function createAccount(body: CreateAccountRequest): Promise<Account> {
  const { data, error, response } = await api.POST('/api/v1/accounts', { body });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'tambah Akun');
}

interface AccountUpdate {
  id: string;
  body: UpdateAccountRequest;
}

async function updateAccount({ id, body }: AccountUpdate): Promise<Account> {
  const { data, error, response } = await api.PUT('/api/v1/accounts/{accountId}', {
    params: { path: { accountId: id } },
    body,
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'ubah Akun');
}

// A saved Account can move within the tree, so the whole tree is reloaded. A failed save
// reloads too: after a version conflict the tree must show the newer data and version.
export function useCreateAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createAccount,
    onSettled: () => queryClient.invalidateQueries({ queryKey: accountsQueryKey }),
  });
}

export function useUpdateAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateAccount,
    onSettled: () => queryClient.invalidateQueries({ queryKey: accountsQueryKey }),
  });
}
