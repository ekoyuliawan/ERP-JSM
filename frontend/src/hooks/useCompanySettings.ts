import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, type CompanySettings, type UpdateCompanySettingsRequest } from '../lib/api/client';
import { unwrap, unwrapEmpty } from '../lib/api/errors';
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
      // /me carries the kop of the printed documents.
      void queryClient.invalidateQueries({ queryKey: queryKeys.me.all });
    },
  });
}

async function saveCompanyLogo(file: File): Promise<void> {
  unwrapEmpty(
    await api.PUT('/api/v1/company-settings/logo', {
      body: file,
      // The file is the body itself; the server reads its type from its content.
      bodySerializer: () => file,
      headers: { 'Content-Type': 'application/octet-stream' },
    }),
    'unggah logo',
  );
}

async function removeCompanyLogo(): Promise<void> {
  unwrapEmpty(await api.DELETE('/api/v1/company-settings/logo'), 'hapus logo');
}

/** A change to the logo is done once /me, which carries its version, says so. */
function useCompanyLogoMutation<Variables>(mutationFn: (variables: Variables) => Promise<void>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.me.all }),
  });
}

export function useSaveCompanyLogo() {
  return useCompanyLogoMutation(saveCompanyLogo);
}

export function useRemoveCompanyLogo() {
  return useCompanyLogoMutation(removeCompanyLogo);
}
