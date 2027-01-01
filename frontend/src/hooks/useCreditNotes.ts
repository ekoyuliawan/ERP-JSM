import { useQuery } from '@tanstack/react-query';

import {
  api,
  type CancellableLine,
  type CreditNote,
  type CreditNoteFilterOptions,
  type CreditNoteFormOptions,
  type CreditNoteInput,
  type CreditNotePage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import type { CreditNoteSearch } from '../lib/creditNoteSearch';
import { documentListQuery } from '../lib/documentSearch';
import { queryKeys } from '../lib/queryKeys';
import { useAskedAhead } from './useAskedAhead';

/** One page of the list, for the document list module. */
export async function fetchCreditNotes(search: CreditNoteSearch): Promise<CreditNotePage> {
  return unwrap(
    await api.GET('/api/v1/credit-notes', { params: { query: documentListQuery(search) } }),
    'daftar Nota Kredit',
  );
}

/** The form endpoints of Nota Kredit, for the document form module. */
export const creditNoteFormApi = {
  fetchOptions: async (): Promise<CreditNoteFormOptions> => {
    return unwrap(await api.GET('/api/v1/credit-notes/form-options'), 'pilihan Nota Kredit');
  },
  create: async (body: CreditNoteInput): Promise<CreditNote> => {
    return unwrap(await api.POST('/api/v1/credit-notes', { body }), 'simpan Nota Kredit');
  },
  update: async ({ id, version, body }: DocumentUpdate<CreditNoteInput>): Promise<CreditNote> => {
    return unwrap(
      await api.PUT('/api/v1/credit-notes/{creditNoteId}', {
        params: { path: { creditNoteId: id } },
        body: { ...body, version },
      }),
      'simpan Nota Kredit',
    );
  },
};

async function fetchFilterOptions(): Promise<CreditNoteFilterOptions> {
  return unwrap(await api.GET('/api/v1/credit-notes/filter-options'), 'pilihan filter Nota Kredit');
}

/** The Pelanggan the list can be narrowed to: every one, inactive too. */
export function useCreditNoteFilterOptions() {
  return useQuery({
    queryKey: queryKeys.creditNotes.filterOptions,
    queryFn: fetchFilterOptions,
    retry: false,
  });
}

async function fetchInvoiceLines(salesInvoiceId: string): Promise<CancellableLine[]> {
  const page = unwrap(
    await api.GET('/api/v1/credit-notes/invoice-lines', {
      params: { query: { sales_invoice_id: salesInvoiceId } },
    }),
    'baris faktur',
  );
  return page.items;
}

/** The lines of a Faktur Penjualan a Nota Kredit may cancel; nothing is asked before it is chosen. */
export function useInvoiceLines(salesInvoiceId: string) {
  const askedAhead = useAskedAhead();
  return useQuery({
    ...askedAhead,
    queryKey: queryKeys.creditNotes.invoiceLinesOf(salesInvoiceId),
    queryFn: () => fetchInvoiceLines(salesInvoiceId),
    enabled: salesInvoiceId !== '',
    retry: false,
  });
}
