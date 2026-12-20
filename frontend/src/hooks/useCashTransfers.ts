import { useQuery } from '@tanstack/react-query';

import {
  api,
  type CashMovementFilterOptions,
  type CashTransfer,
  type CashTransferFormOptions,
  type CashTransferInput,
  type CashTransferPage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import type { CashMovementSearch } from '../lib/cashMovementSearch';
import { documentListQuery } from '../lib/documentSearch';
import { queryKeys } from '../lib/queryKeys';

/** One page of the list, for the document list module. */
export async function fetchCashTransfers(search: CashMovementSearch): Promise<CashTransferPage> {
  return unwrap(
    await api.GET('/api/v1/cash-transfers', { params: { query: documentListQuery(search) } }),
    'daftar Transfer Kas/Bank',
  );
}

/** The form endpoints of Transfer Kas/Bank, for the document form module. */
export const cashTransferFormApi = {
  fetchOptions: async (): Promise<CashTransferFormOptions> => {
    return unwrap(
      await api.GET('/api/v1/cash-transfers/form-options'),
      'pilihan Transfer Kas/Bank',
    );
  },
  create: async (body: CashTransferInput): Promise<CashTransfer> => {
    return unwrap(await api.POST('/api/v1/cash-transfers', { body }), 'simpan Transfer Kas/Bank');
  },
  update: async ({
    id,
    version,
    body,
  }: DocumentUpdate<CashTransferInput>): Promise<CashTransfer> => {
    return unwrap(
      await api.PUT('/api/v1/cash-transfers/{cashTransferId}', {
        params: { path: { cashTransferId: id } },
        body: { ...body, version },
      }),
      'simpan Transfer Kas/Bank',
    );
  },
};

async function fetchFilterOptions(): Promise<CashMovementFilterOptions> {
  return unwrap(
    await api.GET('/api/v1/cash-transfers/filter-options'),
    'pilihan filter Transfer Kas/Bank',
  );
}

/** The Rekening Kas/Bank the list can be narrowed to: every one, inactive ones too. */
export function useCashTransferFilterOptions() {
  return useQuery({
    queryKey: queryKeys.cashTransfers.filterOptions,
    queryFn: fetchFilterOptions,
    retry: false,
  });
}
