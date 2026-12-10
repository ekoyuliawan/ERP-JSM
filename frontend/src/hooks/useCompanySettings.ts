import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, type CompanySettings, type UpdateCompanySettingsRequest } from '../lib/api/client';
import { failureOf } from '../lib/api/errors';

const companySettingsQueryKey = ['company-settings'] as const;

async function fetchCompanySettings(): Promise<CompanySettings> {
  const { data, error, response } = await api.GET('/api/v1/company-settings');
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'Company Settings');
}

export function useCompanySettings() {
  return useQuery({
    queryKey: companySettingsQueryKey,
    queryFn: fetchCompanySettings,
    retry: false,
  });
}

async function updateCompanySettings(body: UpdateCompanySettingsRequest): Promise<CompanySettings> {
  const { data, error, response } = await api.PUT('/api/v1/company-settings', { body });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'simpan Company Settings');
}

export function useUpdateCompanySettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateCompanySettings,
    onSuccess: (saved) => {
      queryClient.setQueryData(companySettingsQueryKey, saved);
    },
  });
}
