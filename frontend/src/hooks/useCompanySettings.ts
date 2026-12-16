import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, type CompanySettings, type UpdateCompanySettingsRequest } from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';

async function fetchCompanySettings(): Promise<CompanySettings> {
  return unwrap(await api.GET('/api/v1/company-settings'), 'Company Settings');
}

export function useCompanySettings() {
  return useQuery({
    queryKey: queryKeys.companySettings.all,
    queryFn: fetchCompanySettings,
    retry: false,
  });
}

async function updateCompanySettings(body: UpdateCompanySettingsRequest): Promise<CompanySettings> {
  return unwrap(await api.PUT('/api/v1/company-settings', { body }), 'simpan Company Settings');
}

export function useUpdateCompanySettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateCompanySettings,
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.companySettings.all, saved);
    },
  });
}
