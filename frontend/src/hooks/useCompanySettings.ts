import { useQuery } from '@tanstack/react-query';

import { api, type CompanySettings } from '../lib/api/client';

/** The server refused the request: the User's Permissions changed after /me was loaded. */
export class PermissionDeniedError extends Error {
  constructor() {
    super('Tidak memiliki Permission');
    this.name = 'PermissionDeniedError';
  }
}

async function fetchCompanySettings(): Promise<CompanySettings> {
  const { data, response } = await api.GET('/api/v1/company-settings');
  if (data !== undefined) {
    return data;
  }
  if (response.status === 403) {
    throw new PermissionDeniedError();
  }
  throw new Error(`Status Company Settings tidak dikenali: ${String(response.status)}`);
}

export function useCompanySettings() {
  return useQuery({
    queryKey: ['company-settings'],
    queryFn: fetchCompanySettings,
    retry: false,
  });
}
