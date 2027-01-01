import { useMutation, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type ManualJournal,
  type ManualJournalFormOptions,
  type ManualJournalInput,
  type ManualJournalPage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import { documentListQuery } from '../lib/documentSearch';
import { invalidateEntity, queryKeys } from '../lib/queryKeys';
import { type ManualJournalSearch, unreversedBefore } from '../lib/manualJournalSearch';

/** One page of the list, for the document list module. */
export async function fetchManualJournals(search: ManualJournalSearch): Promise<ManualJournalPage> {
  return unwrap(
    await api.GET('/api/v1/manual-journals', { params: { query: documentListQuery(search) } }),
    'daftar Jurnal Umum',
  );
}

/** How many journals dated before `day` are Belum dibalik. */
export async function countUnreversedJournals(day: string): Promise<number> {
  const page = unwrap(
    // One row is enough: the answer carries the count of all of them.
    await api.GET('/api/v1/manual-journals', {
      params: { query: { ...unreversedBefore(day), page_size: 1 } },
    }),
    'daftar Jurnal Umum',
  );
  return page.total;
}

/** Makes the accrual reversal of the posted journal `id`: a new Draf dated as asked. */
export function useCreateAccrualReversal(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (journalDate: string): Promise<ManualJournal> =>
      unwrap(
        await api.POST('/api/v1/manual-journals/{manualJournalId}/reversal', {
          params: { path: { manualJournalId: id } },
          body: { journal_date: journalDate },
        }),
        'pembalikan Jurnal Umum',
      ),
    // The journal reversed now names the Draf, and a refusal says its page is out of date.
    onSettled: () => {
      void invalidateEntity(queryClient, 'manualJournals');
    },
  });
}

/** Takes the mark Perlu dibalik off the posted journal `id`, for good. */
export function useRemoveReversalMark(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<ManualJournal> =>
      unwrap(
        await api.POST('/api/v1/manual-journals/{manualJournalId}/remove-reversal-mark', {
          params: { path: { manualJournalId: id } },
        }),
        'hapus tanda Jurnal Umum',
      ),
    onSuccess: (journal) => {
      queryClient.setQueryData(queryKeys.manualJournals.detail(id), journal);
    },
    // The counts of Belum dibalik change with it, and a refusal says the page is out of date.
    onSettled: () => {
      void invalidateEntity(queryClient, 'manualJournals');
    },
  });
}

/** The form endpoints of Jurnal Umum, for the document form module. */
export const manualJournalFormApi = {
  fetchOptions: async (): Promise<ManualJournalFormOptions> => {
    return unwrap(await api.GET('/api/v1/manual-journals/form-options'), 'pilihan Jurnal Umum');
  },
  create: async (body: ManualJournalInput): Promise<ManualJournal> => {
    return unwrap(await api.POST('/api/v1/manual-journals', { body }), 'simpan Jurnal Umum');
  },
  update: async ({
    id,
    version,
    body,
  }: DocumentUpdate<ManualJournalInput>): Promise<ManualJournal> => {
    return unwrap(
      await api.PUT('/api/v1/manual-journals/{manualJournalId}', {
        params: { path: { manualJournalId: id } },
        body: { ...body, version },
      }),
      'simpan Jurnal Umum',
    );
  },
};
