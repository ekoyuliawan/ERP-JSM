import { useQuery } from '@tanstack/react-query';

import {
  api,
  type CashMovementFilterOptions,
  type CashMovementFormOptions,
  type CashReceipt,
  type CashReceiptInput,
  type CashReceiptPage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import type { CashMovementSearch } from '../lib/cashMovementSearch';
import { documentListQuery } from '../lib/documentSearch';
import { queryKeys } from '../lib/queryKeys';

/** One page of the list, for the document list module. */
export async function fetchCashReceipts(search: CashMovementSearch): Promise<CashReceiptPage> {
  return unwrap(
    await api.GET('/api/v1/cash-receipts', { params: { query: documentListQuery(search) } }),
    'daftar Kas Masuk',
  );
}

/** The form endpoints of Kas Masuk, for the document form module. */
export const cashReceiptFormApi = {
  fetchOptions: async (): Promise<CashMovementFormOptions> => {
    return unwrap(await api.GET('/api/v1/cash-receipts/form-options'), 'pilihan Kas Masuk');
  },
  create: async (body: CashReceiptInput): Promise<CashReceipt> => {
    return unwrap(await api.POST('/api/v1/cash-receipts', { body }), 'simpan Kas Masuk');
  },
  update: async ({ id, version, body }: DocumentUpdate<CashReceiptInput>): Promise<CashReceipt> => {
    return unwrap(
      await api.PUT('/api/v1/cash-receipts/{cashReceiptId}', {
        params: { path: { cashReceiptId: id } },
        body: { ...body, version },
      }),
      'simpan Kas Masuk',
    );
  },
};

async function fetchFilterOptions(): Promise<CashMovementFilterOptions> {
  return unwrap(await api.GET('/api/v1/cash-receipts/filter-options'), 'pilihan filter Kas Masuk');
}

/** The Rekening Kas/Bank the list can be narrowed to: every one, inactive ones too. */
export function useCashReceiptFilterOptions() {
  return useQuery({
    queryKey: queryKeys.cashReceipts.filterOptions,
    queryFn: fetchFilterOptions,
    retry: false,
  });
}
