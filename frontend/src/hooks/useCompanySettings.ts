import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, type CompanySettings, type UpdateCompanySettingsRequest } from '../lib/api/client';
import {
  PermissionDeniedError,
  ServerValidationError,
  VersionConflictError,
} from '../lib/api/errors';

const companySettingsQueryKey = ['company-settings'] as const;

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
  if (response.status === 409) {
    throw new VersionConflictError();
  }
  if (response.status === 422) {
    throw new ServerValidationError(error.errors ?? []);
  }
  if (response.status === 403) {
    throw new PermissionDeniedError();
  }
  throw new Error(`Status simpan Company Settings tidak dikenali: ${String(response.status)}`);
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
