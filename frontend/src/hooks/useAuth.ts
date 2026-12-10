import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, type LoginRequest, type Me } from '../lib/api/client';

const meQueryKey = ['me'] as const;

export class InvalidCredentialsError extends Error {
  constructor() {
    super('Email atau password salah');
    this.name = 'InvalidCredentialsError';
  }
}

async function fetchMe(): Promise<Me> {
  const { data } = await api.GET('/api/v1/me');
  if (data === undefined) {
    throw new Error('Respons /me tidak dikenali');
  }
  return data;
}

export function useMe() {
  return useQuery({ queryKey: meQueryKey, queryFn: fetchMe });
}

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
      queryClient.setQueryData(meQueryKey, me);
    },
  });
}

async function logout(): Promise<void> {
  const { response } = await api.POST('/api/v1/auth/logout');
  if (!response.ok) {
    throw new Error(`Status logout tidak dikenali: ${String(response.status)}`);
  }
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
