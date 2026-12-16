// Hooks take every query key from lib/queryKeys and unwrap answers with one helper, so no hook
// writes a key or copies the data/error/response block.
import { useQuery, useQueryClient } from '@tanstack/react-query';

// want: no-restricted-imports
import { failureOf, unwrap } from '../lib/api/errors';

const queryKeys = { things: { all: ['things'] as const } };

// want: no-restricted-syntax
const thingsQueryKey = ['things'] as const;

export function useThings() {
  return useQuery({
    // want: no-restricted-syntax
    queryKey: ['things', 'list'],
    queryFn: () => unwrap<string[]>([], 'daftar'),
  });
}

export function useConstThings() {
  return useQuery({
    // want: no-restricted-syntax
    queryKey: ['things', 'const'] as const,
    queryFn: () => [thingsQueryKey],
  });
}

export function useKeyedThings() {
  return useQuery({ queryKey: queryKeys.things.all, queryFn: () => [thingsQueryKey] });
}

export function useForgetThing() {
  const queryClient = useQueryClient();
  return () => {
    // want: no-restricted-syntax
    queryClient.setQueryData(['things', 'detail'], undefined);
    // want: no-restricted-syntax
    void queryClient.invalidateQueries({ queryKey: ['things'] });
    return failureOf(new Response(), 'hal');
  };
}
