import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type CreateRoleRequest,
  type RoleDetail,
  type RoleList,
  type UpdateRoleRequest,
} from '../lib/api/client';
import { PermissionDeniedError, unwrap, unwrapEmpty } from '../lib/api/errors';
import { invalidateEntity, queryKeys } from '../lib/queryKeys';

async function fetchRoles(): Promise<RoleList> {
  return unwrap(await api.GET('/api/v1/roles'), 'daftar Role');
}

export function useRoles() {
  return useQuery({ queryKey: queryKeys.roles.lists, queryFn: fetchRoles, retry: false });
}

async function fetchRole(id: string): Promise<RoleDetail> {
  return unwrap(
    await api.GET('/api/v1/roles/{roleId}', { params: { path: { roleId: id } } }),
    'Role',
  );
}

export function useRole(id: string) {
  return useQuery({
    queryKey: queryKeys.roles.detail(id),
    queryFn: () => fetchRole(id),
    retry: false,
  });
}

/** Creates the Role, or changes the one named with the version the edit started from. */
export function useSaveRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      body,
    }: { id?: undefined; body: CreateRoleRequest } | { id: string; body: UpdateRoleRequest }) =>
      id === undefined
        ? unwrap(await api.POST('/api/v1/roles', { body }), 'tambah Role')
        : unwrap(
            await api.PUT('/api/v1/roles/{roleId}', { params: { path: { roleId: id } }, body }),
            'ubah Role',
          ),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.roles.detail(saved.id), saved);
      return queryClient.invalidateQueries({ queryKey: queryKeys.roles.lists });
    },
    // A refusal for lack of a Permission changed nothing, and /me is already being read again.
    onError: (error) =>
      error instanceof PermissionDeniedError ? undefined : invalidateEntity(queryClient, 'roles'),
  });
}

export function useDeleteRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, version }: { id: string; version: number }) => {
      unwrapEmpty(
        await api.DELETE('/api/v1/roles/{roleId}', {
          params: { path: { roleId: id }, query: { version } },
        }),
        'hapus Role',
      );
    },
    // Only the list: the Role's own query is on screen until the page is left.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.roles.lists }),
    onError: (error) =>
      error instanceof PermissionDeniedError ? undefined : invalidateEntity(queryClient, 'roles'),
  });
}

/** Drops a removed Role's own query, once its page is left: going back to it loads it anew. */
export function useForgetRole() {
  const queryClient = useQueryClient();
  return (id: string) => {
    queryClient.removeQueries({ queryKey: queryKeys.roles.detail(id) });
  };
}
