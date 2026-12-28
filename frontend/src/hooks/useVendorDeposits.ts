import { useQuery } from '@tanstack/react-query';

import type { APBillSearch } from '../lib/apBillSearch';
import {
  api,
  type APBillFilterOptions,
  type APBillPage,
  type VendorDeposit,
  type VendorDepositFormOptions,
  type VendorDepositInput,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import { documentListQuery } from '../lib/documentSearch';
import { queryKeys } from '../lib/queryKeys';
import { settlementListQuery } from '../lib/settlementSearch';
import { vendorDeposits } from '../lib/sourceDocuments';
import { type TaxInvoiceChange, taxInvoiceListQuery } from '../lib/taxInvoiceForm';
import { useDocumentChange } from './useSourceDocument';

/** One page of the list, for the document list module. */
export async function fetchVendorDeposits(search: APBillSearch): Promise<APBillPage> {
  return unwrap(
    await api.GET('/api/v1/vendor-deposits', {
      params: { query: settlementListQuery(taxInvoiceListQuery(documentListQuery(search))) },
    }),
    'daftar Uang Muka Vendor',
  );
}

async function fetchFilterOptions(): Promise<APBillFilterOptions> {
  return unwrap(
    await api.GET('/api/v1/vendor-deposits/filter-options'),
    'pilihan filter Uang Muka Vendor',
  );
}

export function useVendorDepositFilterOptions() {
  return useQuery({
    queryKey: queryKeys.vendorDeposits.filterOptions,
    queryFn: fetchFilterOptions,
    retry: false,
  });
}

export function useRecordVendorDepositTaxInvoice() {
  return useDocumentChange(vendorDeposits, async ({ id, ...body }: TaxInvoiceChange) =>
    unwrap(
      await api.PUT('/api/v1/vendor-deposits/{vendorDepositId}/tax-invoice', {
        params: { path: { vendorDepositId: id } },
        body,
      }),
      'catat Faktur Pajak',
    ),
  );
}

/** The form endpoints of Uang Muka Vendor, for the document form module. */
export const vendorDepositFormApi = {
  fetchOptions: async (): Promise<VendorDepositFormOptions> => {
    return unwrap(
      await api.GET('/api/v1/vendor-deposits/form-options'),
      'pilihan Uang Muka Vendor',
    );
  },
  create: async (body: VendorDepositInput): Promise<VendorDeposit> => {
    return unwrap(await api.POST('/api/v1/vendor-deposits', { body }), 'simpan Uang Muka Vendor');
  },
  update: async ({
    id,
    version,
    body,
  }: DocumentUpdate<VendorDepositInput>): Promise<VendorDeposit> => {
    return unwrap(
      await api.PUT('/api/v1/vendor-deposits/{vendorDepositId}', {
        params: { path: { vendorDepositId: id } },
        body: { ...body, version },
      }),
      'simpan Uang Muka Vendor',
    );
  },
};
