import { useQuery } from '@tanstack/react-query';

import {
  api,
  type CashDisbursement,
  type CashMovementFilterOptions,
  type CashMovementFormOptions,
  type CashDisbursementInput,
  type CashDisbursementPage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import type { CashMovementSearch } from '../lib/cashMovementSearch';
import { documentListQuery } from '../lib/documentSearch';
import { queryKeys } from '../lib/queryKeys';

/** One page of the list, for the document list module. */
export async function fetchCashDisbursements(
  search: CashMovementSearch,
): Promise<CashDisbursementPage> {
  return unwrap(
    await api.GET('/api/v1/cash-disbursements', { params: { query: documentListQuery(search) } }),
    'daftar Kas Keluar',
  );
}

/** The form endpoints of Kas Keluar, for the document form module. */
export const cashDisbursementFormApi = {
  fetchOptions: async (): Promise<CashMovementFormOptions> => {
    return unwrap(await api.GET('/api/v1/cash-disbursements/form-options'), 'pilihan Kas Keluar');
  },
  create: async (body: CashDisbursementInput): Promise<CashDisbursement> => {
    return unwrap(await api.POST('/api/v1/cash-disbursements', { body }), 'simpan Kas Keluar');
  },
  update: async ({
    id,
    version,
    body,
  }: DocumentUpdate<CashDisbursementInput>): Promise<CashDisbursement> => {
    return unwrap(
      await api.PUT('/api/v1/cash-disbursements/{cashDisbursementId}', {
        params: { path: { cashDisbursementId: id } },
        body: { ...body, version },
      }),
      'simpan Kas Keluar',
    );
  },
};

async function fetchFilterOptions(): Promise<CashMovementFilterOptions> {
  return unwrap(
    await api.GET('/api/v1/cash-disbursements/filter-options'),
    'pilihan filter Kas Keluar',
  );
}

/** The Rekening Kas/Bank the list can be narrowed to: every one, inactive ones too. */
export function useCashDisbursementFilterOptions() {
  return useQuery({
    queryKey: queryKeys.cashDisbursements.filterOptions,
    queryFn: fetchFilterOptions,
    retry: false,
  });
}
