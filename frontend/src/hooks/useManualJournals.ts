import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type ManualJournal,
  type ManualJournalFormOptions,
  type ManualJournalInput,
  type ManualJournalPage,
} from '../lib/api/client';
import { failureOf } from '../lib/api/errors';
import { type ManualJournalSearch, listQuery } from '../lib/manualJournalSearch';

const manualJournalsQueryKey = ['manual-journals'] as const;

async function fetchManualJournals(search: ManualJournalSearch): Promise<ManualJournalPage> {
  const { data, error, response } = await api.GET('/api/v1/manual-journals', {
    params: { query: listQuery(search) },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'daftar Jurnal Umum');
}

// The previous page stays on screen while the next one loads, so the table does not flash.
// A search the server would reject (an inverted date range) is not sent at all.
export function useManualJournals(search: ManualJournalSearch, enabled: boolean) {
  return useQuery({
    queryKey: [...manualJournalsQueryKey, 'list', search],
    queryFn: () => fetchManualJournals(search),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchManualJournal(id: string): Promise<ManualJournal> {
  const { data, error, response } = await api.GET('/api/v1/manual-journals/{manualJournalId}', {
    params: { path: { manualJournalId: id } },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'Jurnal Umum');
}

function detailKey(id: string) {
  return [...manualJournalsQueryKey, 'detail', id] as const;
}

export function useManualJournal(id: string) {
  return useQuery({
    queryKey: detailKey(id),
    queryFn: () => fetchManualJournal(id),
    retry: false,
  });
}

async function fetchFormOptions(): Promise<ManualJournalFormOptions> {
  const { data, error, response } = await api.GET('/api/v1/manual-journals/form-options');
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'pilihan Jurnal Umum');
}

export function useManualJournalFormOptions() {
  return useQuery({
    queryKey: [...manualJournalsQueryKey, 'form-options'],
    queryFn: fetchFormOptions,
    retry: false,
  });
}

async function createManualJournal(body: ManualJournalInput): Promise<ManualJournal> {
  const { data, error, response } = await api.POST('/api/v1/manual-journals', { body });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'simpan Jurnal Umum');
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
  const { data, error, response } = await api.PUT('/api/v1/manual-journals/{manualJournalId}', {
    params: { path: { manualJournalId: id } },
    body: { ...body, version },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'simpan Jurnal Umum');
}

async function deleteManualJournal({ id, version }: ManualJournalVersion): Promise<void> {
  const { error, response } = await api.DELETE('/api/v1/manual-journals/{manualJournalId}', {
    params: { path: { manualJournalId: id }, query: { version } },
  });
  if (response.status !== 204) {
    throw failureOf(response, error, 'hapus Jurnal Umum');
  }
}

async function submitManualJournal({ id, version }: ManualJournalVersion) {
  const { data, error, response } = await api.POST(
    '/api/v1/manual-journals/{manualJournalId}/submit',
    { params: { path: { manualJournalId: id } }, body: { version } },
  );
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'ajukan Jurnal Umum');
}

async function returnManualJournalToDraft({ id, version }: ManualJournalVersion) {
  const { data, error, response } = await api.POST(
    '/api/v1/manual-journals/{manualJournalId}/return-to-draft',
    { params: { path: { manualJournalId: id } }, body: { version } },
  );
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'kembalikan Jurnal Umum ke Draf');
}

async function postManualJournal({ id, version }: ManualJournalVersion) {
  const { data, error, response } = await api.POST(
    '/api/v1/manual-journals/{manualJournalId}/post',
    { params: { path: { manualJournalId: id } }, body: { version } },
  );
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'posting Jurnal Umum');
}

/** Voiding a POSTED journal: the date of its Jurnal Pembalik and why. */
export interface ManualJournalVoid extends ManualJournalVersion {
  void_date: string;
  reason: string;
}

async function voidManualJournal({ id, version, void_date, reason }: ManualJournalVoid) {
  const { data, error, response } = await api.POST(
    '/api/v1/manual-journals/{manualJournalId}/void',
    { params: { path: { manualJournalId: id } }, body: { version, void_date, reason } },
  );
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'void Jurnal Umum');
}

// Every change can move a journal between pages and filters, so lists and details reload.
// A failed change reloads too, so a version conflict shows the newer data.
function useManualJournalMutation<Variables, Result>(
  fn: (variables: Variables) => Promise<Result>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => queryClient.invalidateQueries({ queryKey: manualJournalsQueryKey }),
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
// version conflict shows the newer data.
function useManualJournalTransition<Change extends ManualJournalVersion>(
  fn: (change: Change) => Promise<ManualJournal>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (journal) => {
      queryClient.setQueryData(detailKey(journal.id), journal);
      void queryClient.invalidateQueries({ queryKey: [...manualJournalsQueryKey, 'list'] });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: manualJournalsQueryKey });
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
  return useManualJournalTransition(postManualJournal);
}

export function useVoidManualJournal() {
  return useManualJournalTransition(voidManualJournal);
}

// After a delete the journal is gone: its detail is dropped rather than reloaded (which would
// only answer 404 while the page navigates away), and the lists reload. A failed delete
// reloads everything, so a version conflict shows the newer data.
export function useDeleteManualJournal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteManualJournal,
    onSuccess: (_, { id }) => {
      queryClient.removeQueries({ queryKey: detailKey(id) });
      void queryClient.invalidateQueries({ queryKey: [...manualJournalsQueryKey, 'list'] });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: manualJournalsQueryKey });
    },
  });
}
