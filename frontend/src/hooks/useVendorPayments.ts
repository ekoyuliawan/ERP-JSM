import { useQuery } from '@tanstack/react-query';

import {
  api,
  type OpenBill,
  type VendorPayment,
  type VendorPaymentFilterOptions,
  type VendorPaymentFormOptions,
  type VendorPaymentInput,
  type VendorPaymentPage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { inFormFields } from '../lib/api/formFields';
import { isDate } from '../lib/dates';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import type { VendorPaymentSearch } from '../lib/vendorPaymentSearch';
import { documentListQuery } from '../lib/documentSearch';
import { queryKeys } from '../lib/queryKeys';
import { useAskedAhead } from './useAskedAhead';

/** One page of the list, for the document list module. */
export async function fetchVendorPayments(search: VendorPaymentSearch): Promise<VendorPaymentPage> {
  return unwrap(
    await api.GET('/api/v1/vendor-payments', { params: { query: documentListQuery(search) } }),
    'daftar Pembayaran Vendor',
  );
}

/** The form endpoints of Pembayaran Vendor, for the document form module. */
export const vendorPaymentFormApi = {
  fetchOptions: async (): Promise<VendorPaymentFormOptions> => {
    return unwrap(
      await api.GET('/api/v1/vendor-payments/form-options'),
      'pilihan Pembayaran Vendor',
    );
  },
  create: (body: VendorPaymentInput): Promise<VendorPayment> =>
    inFormFields(
      api
        .POST('/api/v1/vendor-payments', { body })
        .then((result) => unwrap(result, 'simpan Pembayaran Vendor')),
    ),
  update: ({ id, version, body }: DocumentUpdate<VendorPaymentInput>): Promise<VendorPayment> =>
    inFormFields(
      api
        .PUT('/api/v1/vendor-payments/{vendorPaymentId}', {
          params: { path: { vendorPaymentId: id } },
          body: { ...body, version },
        })
        .then((result) => unwrap(result, 'simpan Pembayaran Vendor')),
    ),
};

async function fetchFilterOptions(): Promise<VendorPaymentFilterOptions> {
  return unwrap(
    await api.GET('/api/v1/vendor-payments/filter-options'),
    'pilihan filter Pembayaran Vendor',
  );
}

/** The Vendor and Rekening Kas/Bank the list can be narrowed to: every one, inactive too. */
export function useVendorPaymentFilterOptions() {
  return useQuery({
    queryKey: queryKeys.vendorPayments.filterOptions,
    queryFn: fetchFilterOptions,
    retry: false,
  });
}

async function fetchOpenBills(vendorId: string, date: string): Promise<OpenBill[]> {
  const page = unwrap(
    await api.GET('/api/v1/vendor-payments/open-bills', {
      params: { query: { vendor_id: vendorId, date } },
    }),
    'tagihan terbuka',
  );
  return page.items;
}

/** The bills of a Vendor open on a date; nothing is asked until both are chosen. */
export function useOpenBills(vendorId: string, date: string) {
  const asked = vendorId !== '' && isDate(date);
  const askedAhead = useAskedAhead();
  return useQuery({
    ...askedAhead,
    queryKey: queryKeys.vendorPayments.openBillsOf(vendorId, date),
    queryFn: () => fetchOpenBills(vendorId, date),
    enabled: asked,
    retry: false,
  });
}
