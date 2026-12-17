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
import type { ManualJournalSearch } from '../lib/manualJournalSearch';

/** One page of the list, for the document list module. */
export async function fetchManualJournals(search: ManualJournalSearch): Promise<ManualJournalPage> {
  return unwrap(
    await api.GET('/api/v1/manual-journals', { params: { query: documentListQuery(search) } }),
    'daftar Jurnal Umum',
  );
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
