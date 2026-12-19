import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type BankReconciliation,
  type BankReconciliationFormOptions,
  type BankReconciliationPage,
  type CreateBankReconciliationRequest,
  type UpdateBankReconciliationRequest,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import {
  type BankReconciliationSearch,
  bankReconciliationPageSize,
} from '../lib/bankReconciliation';
import { invalidateEntity, queryKeys } from '../lib/queryKeys';

async function fetchBankReconciliations(
  search: BankReconciliationSearch,
): Promise<BankReconciliationPage> {
  return unwrap(
    await api.GET('/api/v1/bank-reconciliations', {
      params: {
        query: {
          page: search.page,
          page_size: bankReconciliationPageSize,
          ...(search.cash_account_id === undefined
            ? {}
            : { cash_account_id: search.cash_account_id }),
        },
      },
    }),
    'daftar Rekonsiliasi Bank',
  );
}

// The previous page stays on screen while the next one loads, so the table does not flash.
export function useBankReconciliations(search: BankReconciliationSearch) {
  return useQuery({
    queryKey: queryKeys.bankReconciliations.list(search),
    queryFn: () => fetchBankReconciliations(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchFormOptions(): Promise<BankReconciliationFormOptions> {
  return unwrap(
    await api.GET('/api/v1/bank-reconciliations/form-options'),
    'pilihan Rekonsiliasi Bank',
  );
}

// Saving a Cash Account reloads these choices (lib/queryKeys).
export function useBankReconciliationFormOptions() {
  return useQuery({
    queryKey: queryKeys.bankReconciliations.formOptions,
    queryFn: fetchFormOptions,
    retry: false,
  });
}

export function useBankReconciliation(id: string) {
  return useQuery({
    queryKey: queryKeys.bankReconciliations.detail(id),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/bank-reconciliations/{bankReconciliationId}', {
          params: { path: { bankReconciliationId: id } },
        }),
        'Rekonsiliasi Bank',
      ),
    retry: false,
  });
}

// The new Draf is written under its detail, so the page it opens does not wait for a read.
export function useStartBankReconciliation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateBankReconciliationRequest) =>
      unwrap(await api.POST('/api/v1/bank-reconciliations', { body }), 'mulai Rekonsiliasi Bank'),
    onSuccess: (started) => {
      queryClient.setQueryData(queryKeys.bankReconciliations.detail(started.id), started);
      void queryClient.invalidateQueries({ queryKey: queryKeys.bankReconciliations.lists });
    },
  });
}

/** What a Draf is saved with: everything of the update but the version, which the hook adds. */
export type DraftChange = Omit<UpdateBankReconciliationRequest, 'version'>;

export type ReconciliationChange =
  | {
      action: 'save';
      current: BankReconciliation;
      body: DraftChange;
    }
  | {
      action: 'complete';
      current: BankReconciliation;
      /** What was changed on the page since it was last saved; none when it was not. */
      unsaved: DraftChange | undefined;
    }
  | { action: 'reopen'; current: BankReconciliation };

async function saveDraft(
  id: string,
  version: number,
  body: DraftChange,
): Promise<BankReconciliation> {
  return unwrap(
    await api.PUT('/api/v1/bank-reconciliations/{bankReconciliationId}', {
      params: { path: { bankReconciliationId: id } },
      body: { ...body, version },
    }),
    'simpan Rekonsiliasi Bank',
  );
}

async function transition(
  action: 'complete' | 'reopen',
  { id, version }: BankReconciliation,
): Promise<BankReconciliation> {
  const params = { path: { bankReconciliationId: id } };
  const body = { version };
  return action === 'complete'
    ? unwrap(
        await api.POST('/api/v1/bank-reconciliations/{bankReconciliationId}/complete', {
          params,
          body,
        }),
        'selesaikan Rekonsiliasi Bank',
      )
    : unwrap(
        await api.POST('/api/v1/bank-reconciliations/{bankReconciliationId}/reopen', {
          params,
          body,
        }),
        'buka kembali Rekonsiliasi Bank',
      );
}

/**
 * Save, Selesai, or Buka kembali on a reconciliation. Selesai first saves what the User changed,
 * so the server completes what the page shows. The answer is written under the detail; a failure
 * reloads everything, so a version conflict shows the newer data.
 */
export function useChangeBankReconciliation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (change: ReconciliationChange) => {
      const { current } = change;
      if (change.action === 'save') {
        return saveDraft(current.id, current.version, change.body);
      }
      if (change.action === 'reopen') {
        return transition('reopen', current);
      }
      const saved =
        change.unsaved === undefined
          ? current
          : await saveDraft(current.id, current.version, change.unsaved);
      return transition('complete', saved);
    },
    onSuccess: (changed) => {
      queryClient.setQueryData(queryKeys.bankReconciliations.detail(changed.id), changed);
      void queryClient.invalidateQueries({ queryKey: queryKeys.bankReconciliations.lists });
    },
    onError: () => {
      void invalidateEntity(queryClient, 'bankReconciliations');
    },
  });
}
