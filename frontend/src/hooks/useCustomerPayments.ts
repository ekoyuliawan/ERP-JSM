import { useQuery } from '@tanstack/react-query';

import {
  api,
  type CustomerPayment,
  type CustomerPaymentFilterOptions,
  type CustomerPaymentFormOptions,
  type CustomerPaymentInput,
  type CustomerPaymentPage,
  type OpenInvoice,
} from '../lib/api/client';
import { ServerValidationError, unwrap } from '../lib/api/errors';
import { isDate } from '../lib/dates';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import type { CustomerPaymentSearch } from '../lib/customerPaymentSearch';
import { documentListQuery } from '../lib/documentSearch';
import { queryKeys } from '../lib/queryKeys';

/** One page of the list, for the document list module. */
export async function fetchCustomerPayments(
  search: CustomerPaymentSearch,
): Promise<CustomerPaymentPage> {
  return unwrap(
    await api.GET('/api/v1/customer-payments', { params: { query: documentListQuery(search) } }),
    'daftar Penerimaan Pelanggan',
  );
}

/**
 * The form names the allocations `lines`, as every document's form does, while the API names
 * them `allocations`: a refusal says which allocation it means in the form's own words.
 */
async function inFormFields<Saved>(save: Promise<Saved>): Promise<Saved> {
  try {
    return await save;
  } catch (error) {
    if (error instanceof ServerValidationError) {
      throw new ServerValidationError(
        error.fields.map((field) => ({
          ...field,
          field: field.field.replace(/^allocations(?=\.|$)/, 'lines'),
        })),
      );
    }
    throw error;
  }
}

/** The form endpoints of Penerimaan Pelanggan, for the document form module. */
export const customerPaymentFormApi = {
  fetchOptions: async (): Promise<CustomerPaymentFormOptions> => {
    return unwrap(
      await api.GET('/api/v1/customer-payments/form-options'),
      'pilihan Penerimaan Pelanggan',
    );
  },
  create: (body: CustomerPaymentInput): Promise<CustomerPayment> =>
    inFormFields(
      api
        .POST('/api/v1/customer-payments', { body })
        .then((result) => unwrap(result, 'simpan Penerimaan Pelanggan')),
    ),
  update: ({ id, version, body }: DocumentUpdate<CustomerPaymentInput>): Promise<CustomerPayment> =>
    inFormFields(
      api
        .PUT('/api/v1/customer-payments/{customerPaymentId}', {
          params: { path: { customerPaymentId: id } },
          body: { ...body, version },
        })
        .then((result) => unwrap(result, 'simpan Penerimaan Pelanggan')),
    ),
};

async function fetchFilterOptions(): Promise<CustomerPaymentFilterOptions> {
  return unwrap(
    await api.GET('/api/v1/customer-payments/filter-options'),
    'pilihan filter Penerimaan Pelanggan',
  );
}

/** The Pelanggan and Rekening Kas/Bank the list can be narrowed to: every one, inactive too. */
export function useCustomerPaymentFilterOptions() {
  return useQuery({
    queryKey: queryKeys.customerPayments.filterOptions,
    queryFn: fetchFilterOptions,
    retry: false,
  });
}

async function fetchOpenInvoices(customerId: string, date: string): Promise<OpenInvoice[]> {
  const page = unwrap(
    await api.GET('/api/v1/customer-payments/open-invoices', {
      params: { query: { customer_id: customerId, date } },
    }),
    'faktur terbuka',
  );
  return page.items;
}

/** The invoices a Pelanggan has open on a date; nothing is asked until both are chosen. */
export function useOpenInvoices(customerId: string, date: string) {
  const asked = customerId !== '' && isDate(date);
  return useQuery({
    queryKey: queryKeys.customerPayments.openInvoicesOf(customerId, date),
    queryFn: () => fetchOpenInvoices(customerId, date),
    enabled: asked,
    retry: false,
  });
}
