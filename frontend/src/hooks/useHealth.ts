import { useQuery } from '@tanstack/react-query';

import { api, type Health } from '../lib/api/client';

export const healthQueryKey = ['health'] as const;

// A 503 is a valid answer ("database unavailable"), not a failure, so both the 200 and
// 503 bodies resolve as data. Only a network failure or an undeclared status errors.
async function fetchHealth(): Promise<Health> {
  const { data, error, response } = await api.GET('/healthz');
  if (data) {
    return data;
  }
  if (response.status === 503) {
    return error;
  }
  throw new Error(`Status /healthz tidak dikenali: ${String(response.status)}`);
}

export function useHealth() {
  return useQuery({ queryKey: healthQueryKey, queryFn: fetchHealth });
}
