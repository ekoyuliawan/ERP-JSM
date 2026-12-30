import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type ChangePasswordRequest,
  type LoginRequest,
  type Me,
  UnauthenticatedError,
} from '../lib/api/client';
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
      // Nothing read before belongs to whoever this is: a Session that ended leaves its cache
      // behind when the User goes Back to here.
      queryClient.removeQueries({
        predicate: ({ queryKey }) => queryKey[0] !== queryKeys.me.all[0],
      });
      queryClient.setQueryData(queryKeys.me.all, me);
    },
  });
}

/**
 * Signs in where a Session ended, over what is on screen. `userId` is who it was: what someone
 * else reads must not be what was cached for them. The User with a Temporary Password is not back
 * until `resume` is called, once they have replaced it.
 */
export function useSignInAgain(userId: string, onSignedIn: (other: boolean) => void) {
  const queryClient = useQueryClient();
  const resume = () => {
    onSignedIn(false);
    // What failed to load while the Session was gone, and what may have changed since.
    void queryClient.invalidateQueries();
  };
  const signIn = useMutation({
    mutationFn: login,
    onSuccess: (me) => {
      const other = me.id !== userId;
      if (other) {
        queryClient.removeQueries({
          predicate: ({ queryKey }) => queryKey[0] !== queryKeys.me.all[0],
        });
      }
      queryClient.setQueryData(queryKeys.me.all, me);
      if (other) {
        onSignedIn(true);
      } else if (!me.must_change_password) {
        resume();
      }
    },
  });
  return { signIn, resume };
}

async function logout(): Promise<void> {
  try {
    unwrapEmpty(await api.POST('/api/v1/auth/logout'), 'logout');
  } catch (error) {
    // A Session that has ended is logged out.
    if (!(error instanceof UnauthenticatedError)) {
      throw error;
    }
  }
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
  return useMutation({ mutationFn: logout });
}
