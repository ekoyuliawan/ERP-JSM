import { useQuery } from '@tanstack/react-query';

import {
  api,
  type CustomerDeposit,
  type CustomerDepositFormOptions,
  type CustomerDepositInput,
  type SalesInvoiceFilterOptions,
  type SalesInvoicePage,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import { documentListQuery } from '../lib/documentSearch';
import { queryKeys } from '../lib/queryKeys';
import type { SalesInvoiceSearch } from '../lib/salesInvoiceSearch';
import { settlementListQuery } from '../lib/settlementSearch';
import { customerDeposits } from '../lib/sourceDocuments';
import { type TaxInvoiceChange, taxInvoiceListQuery } from '../lib/taxInvoiceForm';
import { useDocumentChange } from './useSourceDocument';

/** One page of the list, for the document list module; a Uang Muka is filtered as an invoice is. */
export async function fetchCustomerDeposits(search: SalesInvoiceSearch): Promise<SalesInvoicePage> {
  return unwrap(
    await api.GET('/api/v1/customer-deposits', {
      params: { query: settlementListQuery(taxInvoiceListQuery(documentListQuery(search))) },
    }),
    'daftar Uang Muka Pelanggan',
  );
}

/** How many posted Uang Muka with PPN still have no Faktur Pajak recorded. */
export async function countCustomerDepositsWithoutTaxInvoice(): Promise<number> {
  const page = unwrap(
    await api.GET('/api/v1/customer-deposits', {
      params: { query: { tax_invoice_recorded: false, page_size: 1 } },
    }),
    'daftar Uang Muka Pelanggan',
  );
  return page.total;
}

async function fetchFilterOptions(): Promise<SalesInvoiceFilterOptions> {
  return unwrap(
    await api.GET('/api/v1/customer-deposits/filter-options'),
    'pilihan filter Uang Muka Pelanggan',
  );
}

export function useCustomerDepositFilterOptions() {
  return useQuery({
    queryKey: queryKeys.customerDeposits.filterOptions,
    queryFn: fetchFilterOptions,
    retry: false,
  });
}

export function useRecordCustomerDepositTaxInvoice() {
  return useDocumentChange(customerDeposits, async ({ id, ...body }: TaxInvoiceChange) =>
    unwrap(
      await api.PUT('/api/v1/customer-deposits/{customerDepositId}/tax-invoice', {
        params: { path: { customerDepositId: id } },
        body,
      }),
      'catat Faktur Pajak',
    ),
  );
}

/** The form endpoints of Uang Muka Pelanggan, for the document form module. */
export const customerDepositFormApi = {
  fetchOptions: async (): Promise<CustomerDepositFormOptions> => {
    return unwrap(
      await api.GET('/api/v1/customer-deposits/form-options'),
      'pilihan Uang Muka Pelanggan',
    );
  },
  create: async (body: CustomerDepositInput): Promise<CustomerDeposit> => {
    return unwrap(
      await api.POST('/api/v1/customer-deposits', { body }),
      'simpan Uang Muka Pelanggan',
    );
  },
  update: async ({
    id,
    version,
    body,
  }: DocumentUpdate<CustomerDepositInput>): Promise<CustomerDeposit> => {
    return unwrap(
      await api.PUT('/api/v1/customer-deposits/{customerDepositId}', {
        params: { path: { customerDepositId: id } },
        body: { ...body, version },
      }),
      'simpan Uang Muka Pelanggan',
    );
  },
};
