import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type Account,
  type AccountTreeNode,
  type CreateAccountRequest,
  type UpdateAccountRequest,
} from '../lib/api/client';
import {
  PermissionDeniedError,
  ServerValidationError,
  VersionConflictError,
} from '../lib/api/errors';

const accountsQueryKey = ['accounts'] as const;

async function fetchAccounts(): Promise<AccountTreeNode[]> {
  const { data, response } = await api.GET('/api/v1/accounts');
  if (data !== undefined) {
    return data.items;
  }
  if (response.status === 403) {
    throw new PermissionDeniedError();
  }
  throw new Error(`Status Bagan Akun tidak dikenali: ${String(response.status)}`);
}

export function useAccounts() {
  return useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts, retry: false });
}

async function createAccount(body: CreateAccountRequest): Promise<Account> {
  const { data, error, response } = await api.POST('/api/v1/accounts', { body });
  if (data !== undefined) {
    return data;
  }
  if (response.status === 422) {
    throw new ServerValidationError(error.errors ?? []);
  }
  if (response.status === 403) {
    throw new PermissionDeniedError();
  }
  throw new Error(`Status tambah Akun tidak dikenali: ${String(response.status)}`);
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
  if (response.status === 409) {
    throw new VersionConflictError();
  }
  if (response.status === 422) {
    throw new ServerValidationError(error.errors ?? []);
  }
  if (response.status === 403) {
    throw new PermissionDeniedError();
  }
  throw new Error(`Status ubah Akun tidak dikenali: ${String(response.status)}`);
}

// A saved Account can move within the tree, so the whole tree is reloaded.
export function useCreateAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createAccount,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountsQueryKey }),
  });
}

export function useUpdateAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateAccount,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountsQueryKey }),
  });
}
