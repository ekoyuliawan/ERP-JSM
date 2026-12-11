import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type AccountMapping,
  type AccountMappingCode,
  type UpdateAccountMappingRequest,
} from '../lib/api/client';
import { failureOf } from '../lib/api/errors';

const accountMappingsQueryKey = ['account-mappings'] as const;

async function fetchAccountMappings(): Promise<AccountMapping[]> {
  const { data, error, response } = await api.GET('/api/v1/account-mappings');
  if (data !== undefined) {
    return data.items;
  }
  throw failureOf(response, error, 'Pemetaan Akun');
}

export function useAccountMappings() {
  return useQuery({
    queryKey: accountMappingsQueryKey,
    queryFn: fetchAccountMappings,
    retry: false,
  });
}

interface AccountMappingUpdate {
  code: AccountMappingCode;
  body: UpdateAccountMappingRequest;
}

async function updateAccountMapping({ code, body }: AccountMappingUpdate): Promise<AccountMapping> {
  const { data, error, response } = await api.PUT('/api/v1/account-mappings/{code}', {
    params: { path: { code } },
    body,
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'ubah Pemetaan Akun');
}

// A failed save reloads too: after a version conflict the page must show the newer mapping,
// or saving again would send the same stale version.
export function useUpdateAccountMapping() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateAccountMapping,
    onSettled: () => queryClient.invalidateQueries({ queryKey: accountMappingsQueryKey }),
  });
}
