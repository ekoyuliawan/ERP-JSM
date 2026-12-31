import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, type ApprovalSettings, type UpdateApprovalSettingsRequest } from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { invalidateEntity, queryKeys } from '../lib/queryKeys';

async function fetchApprovalSettings(): Promise<ApprovalSettings> {
  return unwrap(await api.GET('/api/v1/approval-settings'), 'Persetujuan Dokumen');
}

export function useApprovalSettings() {
  return useQuery({
    queryKey: queryKeys.approvalSettings.all,
    queryFn: fetchApprovalSettings,
    retry: false,
  });
}

async function updateApprovalSettings(
  body: UpdateApprovalSettingsRequest,
): Promise<ApprovalSettings> {
  return unwrap(await api.PUT('/api/v1/approval-settings', { body }), 'simpan Persetujuan Dokumen');
}

export function useUpdateApprovalSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateApprovalSettings,
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.approvalSettings.all, saved);
      // Whether one's own submission may be posted travels with the signed-in User.
      void queryClient.invalidateQueries({ queryKey: queryKeys.me.all });
      // Which of them wait for an Approval has changed with it.
      void invalidateEntity(queryClient, 'salesInvoices');
    },
  });
}
