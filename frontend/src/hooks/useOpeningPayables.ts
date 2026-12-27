import {
  api,
  type OpeningPayable,
  type OpeningPayableFormOptions,
  type OpeningPayableInput,
  type OpeningPayablePage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import { documentListQuery } from '../lib/documentSearch';
import type { OpeningPayableSearch } from '../lib/openingPayableSearch';

/** One page of the list, for the document list module. */
export async function fetchOpeningPayables(
  search: OpeningPayableSearch,
): Promise<OpeningPayablePage> {
  return unwrap(
    await api.GET('/api/v1/opening-payables', { params: { query: documentListQuery(search) } }),
    'daftar Saldo Awal Utang',
  );
}

/** The form endpoints of Saldo Awal Utang, for the document form module. */
export const openingPayableFormApi = {
  fetchOptions: async (): Promise<OpeningPayableFormOptions> => {
    return unwrap(
      await api.GET('/api/v1/opening-payables/form-options'),
      'pilihan Saldo Awal Utang',
    );
  },
  create: async (body: OpeningPayableInput): Promise<OpeningPayable> => {
    return unwrap(await api.POST('/api/v1/opening-payables', { body }), 'simpan Saldo Awal Utang');
  },
  update: async ({
    id,
    version,
    body,
  }: DocumentUpdate<OpeningPayableInput>): Promise<OpeningPayable> => {
    return unwrap(
      await api.PUT('/api/v1/opening-payables/{openingPayableId}', {
        params: { path: { openingPayableId: id } },
        body: { ...body, version },
      }),
      'simpan Saldo Awal Utang',
    );
  },
};
