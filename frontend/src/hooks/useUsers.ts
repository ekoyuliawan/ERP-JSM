import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type CreateUserRequest,
  type UpdateUserRequest,
  type User,
  type UserPage,
  type UserWithTemporaryPassword,
} from '../lib/api/client';
import { PermissionDeniedError, unwrap } from '../lib/api/errors';
import { invalidateEntity, queryKeys } from '../lib/queryKeys';
import { recordListQuery, type StatusAndTextSearch } from '../lib/recordSearch';
import type { MasterRecordApi } from './useMasterRecords';

async function fetchUsers({ q, ...search }: StatusAndTextSearch): Promise<UserPage> {
  // The list of Users calls its search `q`, unlike the masters'.
  const query = { ...recordListQuery(search), ...(q === '' ? {} : { q }) };
  return unwrap(await api.GET('/api/v1/users', { params: { query } }), 'daftar User');
}

export function useUsers(search: StatusAndTextSearch) {
  return useQuery({
    queryKey: queryKeys.users.list(search),
    queryFn: () => fetchUsers(search),
    // The rows stay while another page or order of them is on its way.
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export const userApi: MasterRecordApi<
  User,
  CreateUserRequest,
  Omit<UpdateUserRequest, 'version'>,
  UserWithTemporaryPassword
> = {
  create: async (body) => unwrap(await api.POST('/api/v1/users', { body }), 'tambah User'),
  update: async (userId, body) =>
    unwrap(
      await api.PUT('/api/v1/users/{userId}', { params: { path: { userId } }, body }),
      'ubah User',
    ),
  answersSecret: true,
};

/** Who is reset, and the button that asked, for the focus to go back to. */
export interface PasswordReset {
  user: User;
  opener: HTMLElement | null;
}

/** Its answer holds a Temporary Password, so nothing of it is kept once it is let go. */
export function useResetUserPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ user }: PasswordReset) =>
      unwrap(
        await api.POST('/api/v1/users/{userId}/reset-password', {
          params: { path: { userId: user.id } },
          body: { version: user.version },
        }),
        'reset password',
      ),
    gcTime: 0,
    // Not waited for: a secret is shown as it arrives. A refusal for lack of a Permission changed
    // nothing.
    onSettled: (_reset, error) => {
      if (!(error instanceof PermissionDeniedError)) {
        void invalidateEntity(queryClient, 'users');
      }
    },
  });
}
