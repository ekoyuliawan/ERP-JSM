import { useQuery } from '@tanstack/react-query';

import {
  api,
  type CreateUserRequest,
  type User,
  type UserPage,
  type UserWithTemporaryPassword,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';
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
    retry: false,
  });
}

/** A User cannot be changed here yet. */
export const userApi: MasterRecordApi<User, CreateUserRequest, never, UserWithTemporaryPassword> = {
  create: async (body) => unwrap(await api.POST('/api/v1/users', { body }), 'tambah User'),
  createAnswersSecret: true,
};
