import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  api,
  type PaymentTerm,
  type PaymentTermFields,
  type PaymentTermPage,
  type UpdatePaymentTermRequest,
} from '../lib/api/client';
import { ServerValidationError, unwrap } from '../lib/api/errors';
import { type PaymentTermRecord, asRecord } from '../lib/paymentTermForm';
import { queryKeys } from '../lib/queryKeys';
import { type StatusSearch, recordListQuery } from '../lib/recordSearch';
import type { MasterRecordApi } from './useMasterRecords';

async function fetchPaymentTerms(search: StatusSearch): Promise<PaymentTermPage> {
  return unwrap(
    await api.GET('/api/v1/payment-terms', { params: { query: recordListQuery(search) } }),
    'daftar Termin pembayaran',
  );
}

// The previous page stays on screen while the next one loads, so the table does not flash.
export function usePaymentTerms(search: StatusSearch) {
  return useQuery({
    queryKey: queryKeys.paymentTerms.list(search),
    queryFn: () => fetchPaymentTerms(search),
    select: ({ items, total }) => ({ items: items.map(asRecord), total }),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/** The master form names a Payment Term by its `code`, which is its name: errors follow it. */
async function named(save: () => Promise<PaymentTerm>): Promise<PaymentTermRecord> {
  try {
    return asRecord(await save());
  } catch (error) {
    if (error instanceof ServerValidationError) {
      throw new ServerValidationError(
        error.fields.map((one) => (one.field === 'name' ? { ...one, field: 'code' } : one)),
      );
    }
    throw error;
  }
}

export const paymentTermApi: MasterRecordApi<
  PaymentTermRecord,
  PaymentTermFields,
  Omit<UpdatePaymentTermRequest, 'version'>
> = {
  create(body) {
    return named(async () =>
      unwrap(await api.POST('/api/v1/payment-terms', { body }), 'tambah Termin pembayaran'),
    );
  },
  update(id, body) {
    return named(async () =>
      unwrap(
        await api.PUT('/api/v1/payment-terms/{paymentTermId}', {
          params: { path: { paymentTermId: id } },
          body,
        }),
        'ubah Termin pembayaran',
      ),
    );
  },
};
