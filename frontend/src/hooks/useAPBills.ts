import { useQuery } from '@tanstack/react-query';

import type { APBillSearch } from '../lib/apBillSearch';
import {
  api,
  type APBill,
  type APBillFilterOptions,
  type APBillFormOptions,
  type APBillInput,
  type APBillPage,
  type OpenVendorDeposit,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import { documentListQuery } from '../lib/documentSearch';
import { queryKeys } from '../lib/queryKeys';
import { settlementListQuery } from '../lib/settlementSearch';
import { apBills } from '../lib/sourceDocuments';
import { type TaxInvoiceChange, taxInvoiceListQuery } from '../lib/taxInvoiceForm';
import { useDocumentChange } from './useSourceDocument';

/** One page of the list, for the document list module. */
export async function fetchAPBills(search: APBillSearch): Promise<APBillPage> {
  return unwrap(
    await api.GET('/api/v1/ap-bills', {
      params: { query: settlementListQuery(taxInvoiceListQuery(documentListQuery(search))) },
    }),
    'daftar Tagihan Vendor',
  );
}

async function fetchFilterOptions(): Promise<APBillFilterOptions> {
  return unwrap(await api.GET('/api/v1/ap-bills/filter-options'), 'pilihan filter Tagihan Vendor');
}

export function useAPBillFilterOptions() {
  return useQuery({
    queryKey: queryKeys.apBills.filterOptions,
    queryFn: fetchFilterOptions,
    retry: false,
  });
}

export function useRecordAPBillTaxInvoice() {
  return useDocumentChange(apBills, async ({ id, ...body }: TaxInvoiceChange) =>
    unwrap(
      await api.PUT('/api/v1/ap-bills/{apBillId}/tax-invoice', {
        params: { path: { apBillId: id } },
        body,
      }),
      'catat Faktur Pajak',
    ),
  );
}

/** The form endpoints of Tagihan Vendor, for the document form module. */
export const apBillFormApi = {
  fetchOptions: async (): Promise<APBillFormOptions> => {
    return unwrap(await api.GET('/api/v1/ap-bills/form-options'), 'pilihan Tagihan Vendor');
  },
  create: async (body: APBillInput): Promise<APBill> => {
    return unwrap(await api.POST('/api/v1/ap-bills', { body }), 'simpan Tagihan Vendor');
  },
  update: async ({ id, version, body }: DocumentUpdate<APBillInput>): Promise<APBill> => {
    return unwrap(
      await api.PUT('/api/v1/ap-bills/{apBillId}', {
        params: { path: { apBillId: id } },
        body: { ...body, version },
      }),
      'simpan Tagihan Vendor',
    );
  },
};

async function fetchOpenDeposits(vendorId: string): Promise<OpenVendorDeposit[]> {
  const page = unwrap(
    await api.GET('/api/v1/ap-bills/open-deposits', {
      params: { query: { vendor_id: vendorId } },
    }),
    'uang muka Vendor',
  );
  return page.items;
}

/** The Uang Muka Vendor with something left of a Vendor; nothing is asked until one is chosen. */
export function useOpenDeposits(vendorId: string) {
  return useQuery({
    queryKey: queryKeys.apBills.openDepositsOf(vendorId),
    queryFn: () => fetchOpenDeposits(vendorId),
    enabled: vendorId !== '',
    retry: false,
  });
}
