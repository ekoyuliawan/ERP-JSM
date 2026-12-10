import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type Account,
  type AccountTreeNode,
  type CreateAccountRequest,
  type UpdateAccountRequest,
} from '../lib/api/client';
import { failureOf } from '../lib/api/errors';

const accountsQueryKey = ['accounts'] as const;

async function fetchAccounts(): Promise<AccountTreeNode[]> {
  const { data, error, response } = await api.GET('/api/v1/accounts');
  if (data !== undefined) {
    return data.items;
  }
  throw failureOf(response, error, 'Bagan Akun');
}

export function useAccounts() {
  return useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts, retry: false });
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
