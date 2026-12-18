import {
  api,
  type CashDisbursement,
  type CashDisbursementFormOptions,
  type CashDisbursementInput,
  type CashDisbursementPage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import type { CashDisbursementSearch } from '../lib/cashDisbursementSearch';
import { documentListQuery } from '../lib/documentSearch';
import { cashDisbursements } from '../lib/sourceDocuments';
import { useDocumentFormOptions, useSourceDocument } from './useSourceDocument';

/** One page of the list, for the document list module. */
export async function fetchCashDisbursements(
  search: CashDisbursementSearch,
): Promise<CashDisbursementPage> {
  return unwrap(
    await api.GET('/api/v1/cash-disbursements', { params: { query: documentListQuery(search) } }),
    'daftar Kas Keluar',
  );
}

/** The form endpoints of Kas Keluar, for the document form module. */
export const cashDisbursementFormApi = {
  fetchOptions: async (): Promise<CashDisbursementFormOptions> => {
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

export function useCashDisbursement(id: string) {
  return useSourceDocument(cashDisbursements, id);
}

/** The Rekening Kas/Bank the list can be narrowed to: those the form offers. */
export function useCashDisbursementCashAccounts() {
  return useDocumentFormOptions(cashDisbursements, cashDisbursementFormApi.fetchOptions);
}
