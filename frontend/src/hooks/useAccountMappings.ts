import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type AccountMapping,
  type AccountMappingCode,
  type UpdateAccountMappingRequest,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { invalidateEntity, queryKeys } from '../lib/queryKeys';

async function fetchAccountMappings(): Promise<AccountMapping[]> {
  return unwrap(await api.GET('/api/v1/account-mappings'), 'Pemetaan Akun').items;
}

export function useAccountMappings() {
  return useQuery({
    queryKey: queryKeys.accountMappings.all,
    queryFn: fetchAccountMappings,
    retry: false,
  });
}

interface AccountMappingUpdate {
  code: AccountMappingCode;
  body: UpdateAccountMappingRequest;
}

async function updateAccountMapping({ code, body }: AccountMappingUpdate): Promise<AccountMapping> {
  return unwrap(
    await api.PUT('/api/v1/account-mappings/{code}', { params: { path: { code } }, body }),
    'ubah Pemetaan Akun',
  );
}

// A failed save reloads too: after a version conflict the page must show the newer mapping,
// or saving again would send the same stale version.
export function useUpdateAccountMapping() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateAccountMapping,
    // Written at once: should the reload fail, the page would still show what was replaced.
    onSuccess: (saved) => {
      queryClient.setQueryData<AccountMapping[]>(queryKeys.accountMappings.all, (mappings) =>
        mappings?.map((mapping) => (mapping.code === saved.code ? saved : mapping)),
      );
    },
    onSettled: () => invalidateEntity(queryClient, 'accountMappings'),
  });
}
