import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { api, type SearchResults } from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';

/** The server refuses a shorter word. */
export const fewestSearched = 2;

/** How long nothing may be typed before the server is asked. */
const pause = 150;

async function fetchSearch(q: string): Promise<SearchResults> {
  return unwrap(await api.GET('/api/v1/search', { params: { query: { q } } }), 'pencarian');
}

/**
 * The documents and parties found for word. What it holds is always for the word as it stands:
 * an answer to an earlier one is never shown as this one's.
 */
export function useDocumentSearch(word: string, allowed: boolean) {
  const [asked, setAsked] = useState('');
  const wanted = allowed && word.length >= fewestSearched ? word : '';
  useEffect(() => {
    const timer = setTimeout(() => {
      setAsked(wanted);
    }, pause);
    return () => {
      clearTimeout(timer);
    };
  }, [wanted]);
  const query = useQuery({
    queryKey: queryKeys.search.list(asked),
    queryFn: () => fetchSearch(asked),
    enabled: asked !== '' && asked === wanted,
    // Asked anew each time the search is opened: a document may have changed meanwhile.
    gcTime: 0,
    retry: false,
  });
  const current = wanted !== '' && asked === wanted;
  return {
    results: current ? query.data : undefined,
    failed: current && query.isError,
    searching: wanted !== '' && (!current || query.isPending || query.isFetching),
    retry: () => {
      void query.refetch();
    },
  };
}
