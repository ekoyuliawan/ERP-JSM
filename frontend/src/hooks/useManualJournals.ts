import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  api,
  type ManualJournal,
  type ManualJournalFormOptions,
  type ManualJournalInput,
  type ManualJournalPage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentVersion } from '../lib/api/sourceDocumentApi';
import { type ManualJournalSearch, listQuery } from '../lib/manualJournalSearch';
import { queryKeys } from '../lib/queryKeys';
import { manualJournals } from '../lib/sourceDocuments';
import { useDocumentChange, useDocumentTransition, useSourceDocument } from './useSourceDocument';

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

export function useManualJournal(id: string) {
  return useSourceDocument(manualJournals, id);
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

export interface ManualJournalUpdate extends DocumentVersion {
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

export function useCreateManualJournal() {
  return useDocumentChange(manualJournals, createManualJournal);
}

export function useUpdateManualJournal() {
  return useDocumentChange(manualJournals, updateManualJournal);
}

export function useSubmitManualJournal() {
  return useDocumentTransition(manualJournals, 'submit');
}
