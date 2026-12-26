import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, type ChangePasswordRequest, type LoginRequest, type Me } from '../lib/api/client';
import { unwrap, unwrapEmpty } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';

export class InvalidCredentialsError extends Error {
  constructor() {
    super('Email atau password salah');
    this.name = 'InvalidCredentialsError';
  }
}

async function fetchMe(): Promise<Me> {
  return unwrap(await api.GET('/api/v1/me'), 'Session');
}

export function useMe() {
  return useQuery({ queryKey: queryKeys.me.all, queryFn: fetchMe });
}

// A failed login answers 401 like a lost Session, but it is an answer for the form, so the
// status is read here rather than unwrapped.
async function login(credentials: LoginRequest): Promise<Me> {
  const { data, response } = await api.POST('/api/v1/auth/login', { body: credentials });
  if (data !== undefined) {
    return data;
  }
  if (response.status === 401) {
    throw new InvalidCredentialsError();
  }
  throw new Error(`Status login tidak dikenali: ${String(response.status)}`);
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: login,
    onSuccess: (me) => {
      queryClient.setQueryData(queryKeys.me.all, me);
    },
  });
}

async function logout(): Promise<void> {
  unwrapEmpty(await api.POST('/api/v1/auth/logout'), 'logout');
}

async function changePassword(body: ChangePasswordRequest): Promise<void> {
  unwrapEmpty(await api.PUT('/api/v1/me/password', { body }), 'ganti password');
}

export function useChangePassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: changePassword,
    // The password a User chose ends their Temporary Password; /me says so without another read.
    onSuccess: () => {
      queryClient.setQueryData<Me>(queryKeys.me.all, (me) =>
        me === undefined ? undefined : { ...me, must_change_password: false },
      );
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.clear();
    },
  });
}
