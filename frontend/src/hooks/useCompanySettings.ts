import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type CompanySettings,
  type FieldError,
  type UpdateCompanySettingsRequest,
} from '../lib/api/client';

const companySettingsQueryKey = ['company-settings'] as const;

/** The server refused the request: the User's Permissions changed after /me was loaded. */
export class PermissionDeniedError extends Error {
  constructor() {
    super('Tidak memiliki Permission');
    this.name = 'PermissionDeniedError';
  }
}

/** Someone else saved Company Settings after the version this change was based on. */
export class VersionConflictError extends Error {
  constructor() {
    super('Company Settings sudah diubah orang lain');
    this.name = 'VersionConflictError';
  }
}

/** The server rejected individual fields (VALIDATION_FAILED). */
export class ServerValidationError extends Error {
  readonly fields: FieldError[];

  constructor(fields: FieldError[]) {
    super('Input ditolak server');
    this.name = 'ServerValidationError';
    this.fields = fields;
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
