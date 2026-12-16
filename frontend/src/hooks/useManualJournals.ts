import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type ManualJournal,
  type ManualJournalFormOptions,
  type ManualJournalInput,
  type ManualJournalPage,
} from '../lib/api/client';
import { unwrap, unwrapEmpty } from '../lib/api/errors';
import { type ManualJournalSearch, listQuery } from '../lib/manualJournalSearch';
import { invalidateLedger, invalidateEntity, queryKeys } from '../lib/queryKeys';

const keys = queryKeys.manualJournals;

async function fetchManualJournals(search: ManualJournalSearch): Promise<ManualJournalPage> {
  return unwrap(
    await api.GET('/api/v1/manual-journals', { params: { query: listQuery(search) } }),
    'daftar Jurnal Umum',
  );
}

// The previous page stays on screen while the next one loads, so the table does not flash.
// A search the server would reject (an inverted date range) is not sent at all.
export function useManualJournals(search: ManualJournalSearch, enabled: boolean) {
  return useQuery({
    queryKey: keys.list(search),
    queryFn: () => fetchManualJournals(search),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchManualJournal(id: string): Promise<ManualJournal> {
  return unwrap(
    await api.GET('/api/v1/manual-journals/{manualJournalId}', {
      params: { path: { manualJournalId: id } },
    }),
    'Jurnal Umum',
  );
}

export function useManualJournal(id: string) {
  return useQuery({
    queryKey: keys.detail(id),
    queryFn: () => fetchManualJournal(id),
    retry: false,
  });
}

async function fetchFormOptions(): Promise<ManualJournalFormOptions> {
  return unwrap(await api.GET('/api/v1/manual-journals/form-options'), 'pilihan Jurnal Umum');
}

export function useManualJournalFormOptions() {
  return useQuery({
    queryKey: keys.formOptions,
    queryFn: fetchFormOptions,
    retry: false,
  });
}

async function createManualJournal(body: ManualJournalInput): Promise<ManualJournal> {
  return unwrap(await api.POST('/api/v1/manual-journals', { body }), 'simpan Jurnal Umum');
}

/** One journal as of the version the User last saw; a change to it carries that version. */
export interface ManualJournalVersion {
  id: string;
  version: number;
}

export interface ManualJournalUpdate extends ManualJournalVersion {
  body: ManualJournalInput;
}

async function updateManualJournal({
  id,
  version,
  body,
}: ManualJournalUpdate): Promise<ManualJournal> {
  return unwrap(
    await api.PUT('/api/v1/manual-journals/{manualJournalId}', {
      params: { path: { manualJournalId: id } },
      body: { ...body, version },
    }),
    'simpan Jurnal Umum',
  );
}

async function deleteManualJournal({ id, version }: ManualJournalVersion): Promise<void> {
  unwrapEmpty(
    await api.DELETE('/api/v1/manual-journals/{manualJournalId}', {
      params: { path: { manualJournalId: id }, query: { version } },
    }),
    'hapus Jurnal Umum',
  );
}

async function submitManualJournal({ id, version }: ManualJournalVersion) {
  return unwrap(
    await api.POST('/api/v1/manual-journals/{manualJournalId}/submit', {
      params: { path: { manualJournalId: id } },
      body: { version },
    }),
    'ajukan Jurnal Umum',
  );
}

async function returnManualJournalToDraft({ id, version }: ManualJournalVersion) {
  return unwrap(
    await api.POST('/api/v1/manual-journals/{manualJournalId}/return-to-draft', {
      params: { path: { manualJournalId: id } },
      body: { version },
    }),
    'kembalikan Jurnal Umum ke Draf',
  );
}

async function postManualJournal({ id, version }: ManualJournalVersion) {
  return unwrap(
    await api.POST('/api/v1/manual-journals/{manualJournalId}/post', {
      params: { path: { manualJournalId: id } },
      body: { version },
    }),
    'posting Jurnal Umum',
  );
}

/** Voiding a POSTED journal: the date of its Jurnal Pembalik and why. */
export interface ManualJournalVoid extends ManualJournalVersion {
  void_date: string;
  reason: string;
}

async function voidManualJournal({ id, version, void_date, reason }: ManualJournalVoid) {
  return unwrap(
    await api.POST('/api/v1/manual-journals/{manualJournalId}/void', {
      params: { path: { manualJournalId: id } },
      body: { version, void_date, reason },
    }),
    'void Jurnal Umum',
  );
}

// Every change can move a journal between pages and filters, so lists and details reload.
// A failed change reloads too, so a version conflict shows the newer data.
function useManualJournalMutation<Variables, Result>(
  fn: (variables: Variables) => Promise<Result>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => invalidateEntity(queryClient, 'manualJournals'),
  });
}

export function useCreateManualJournal() {
  return useManualJournalMutation(createManualJournal);
}

export function useUpdateManualJournal() {
  return useManualJournalMutation(updateManualJournal);
}

// A status change answers with the journal as it now is, so its detail is updated in place
// rather than reloaded; reloading first would show a page that no longer fits the journal
// (such as its edit form) before the caller moves on. A failed change reloads everything, so a
// version conflict shows the newer data. Posting and voiding also move the ledger.
function useManualJournalTransition<Change extends ManualJournalVersion>(
  fn: (change: Change) => Promise<ManualJournal>,
  { movesLedger = false } = {},
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (journal) => {
      queryClient.setQueryData(keys.detail(journal.id), journal);
      void queryClient.invalidateQueries({ queryKey: keys.lists });
      if (movesLedger) {
        void invalidateLedger(queryClient);
      }
    },
    onError: () => {
      void invalidateEntity(queryClient, 'manualJournals');
    },
  });
}

export function useSubmitManualJournal() {
  return useManualJournalTransition(submitManualJournal);
}

export function useReturnManualJournalToDraft() {
  return useManualJournalTransition(returnManualJournalToDraft);
}

export function usePostManualJournal() {
  return useManualJournalTransition(postManualJournal, { movesLedger: true });
}

export function useVoidManualJournal() {
  return useManualJournalTransition(voidManualJournal, { movesLedger: true });
}

// After a delete the journal is gone: its detail is dropped rather than reloaded (which would
// only answer 404 while the page navigates away), and the lists reload. A failed delete
// reloads everything, so a version conflict shows the newer data.
export function useDeleteManualJournal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteManualJournal,
    onSuccess: (_, { id }) => {
      queryClient.removeQueries({ queryKey: keys.detail(id) });
      void queryClient.invalidateQueries({ queryKey: keys.lists });
    },
    onError: () => {
      void invalidateEntity(queryClient, 'manualJournals');
    },
  });
}
