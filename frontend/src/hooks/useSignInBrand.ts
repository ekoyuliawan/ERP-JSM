import { useQuery } from '@tanstack/react-query';

import { api, type SignInBrand } from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';

async function fetchSignInBrand(): Promise<SignInBrand> {
  return unwrap(await api.GET('/api/v1/sign-in-brand'), 'tanda perusahaan');
}

/** Whose application this is, as anyone may read it: the company's name and its logo. */
export function useSignInBrand() {
  return useQuery({ queryKey: queryKeys.signInBrand.all, queryFn: fetchSignInBrand });
}
