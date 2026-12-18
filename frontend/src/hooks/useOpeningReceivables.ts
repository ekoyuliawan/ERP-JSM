import {
  api,
  type OpeningReceivable,
  type OpeningReceivableFormOptions,
  type OpeningReceivableInput,
  type OpeningReceivablePage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import { documentListQuery } from '../lib/documentSearch';
import type { OpeningReceivableSearch } from '../lib/openingReceivableSearch';

/** One page of the list, for the document list module. */
export async function fetchOpeningReceivables(
  search: OpeningReceivableSearch,
): Promise<OpeningReceivablePage> {
  return unwrap(
    await api.GET('/api/v1/opening-receivables', { params: { query: documentListQuery(search) } }),
    'daftar Saldo Awal Piutang',
  );
}

/** The form endpoints of Saldo Awal Piutang, for the document form module. */
export const openingReceivableFormApi = {
  fetchOptions: async (): Promise<OpeningReceivableFormOptions> => {
    return unwrap(
      await api.GET('/api/v1/opening-receivables/form-options'),
      'pilihan Saldo Awal Piutang',
    );
  },
  create: async (body: OpeningReceivableInput): Promise<OpeningReceivable> => {
    return unwrap(
      await api.POST('/api/v1/opening-receivables', { body }),
      'simpan Saldo Awal Piutang',
    );
  },
  update: async ({
    id,
    version,
    body,
  }: DocumentUpdate<OpeningReceivableInput>): Promise<OpeningReceivable> => {
    return unwrap(
      await api.PUT('/api/v1/opening-receivables/{openingReceivableId}', {
        params: { path: { openingReceivableId: id } },
        body: { ...body, version },
      }),
      'simpan Saldo Awal Piutang',
    );
  },
};
