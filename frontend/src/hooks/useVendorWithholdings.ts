import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type RecordVendorWithholdingInput,
  type VendorWithholding,
  type VendorWithholdingPage,
} from '../lib/api/client';
import { unwrap, unwrapEmpty } from '../lib/api/errors';
import { queryKeys } from '../lib/queryKeys';
import {
  type VendorWithholdingSearch,
  vendorWithholdingQuery,
} from '../lib/vendorWithholdingSearch';

async function fetchVendorWithholdings(
  search: VendorWithholdingSearch,
): Promise<VendorWithholdingPage> {
  return unwrap(
    await api.GET('/api/v1/vendor-withholding-certificates', {
      params: { query: vendorWithholdingQuery(search) },
    }),
    'daftar Bukti Potong Vendor',
  );
}

export type VendorWithholdingRow = VendorWithholding & { id: string };

const withIds = (page: VendorWithholdingPage) => ({
  ...page,
  items: page.items.map((item): VendorWithholdingRow => ({ ...item, id: item.ap_bill_id })),
});

/** One page of the list; a range the server would reject (inverted dates) is not asked for. */
export function useVendorWithholdings(search: VendorWithholdingSearch, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.vendorWithholdings.list(vendorWithholdingQuery(search)),
    queryFn: () => fetchVendorWithholdings(search),
    enabled,
    // A row of a list is known by its id, which here is its bill's.
    select: withIds,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/** Also after a refusal: it says the list shown is no longer what is stored. */
function useReloadVendorWithholdings() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.vendorWithholdings.all });
}

export function useRecordVendorWithholding() {
  const reload = useReloadVendorWithholdings();
  return useMutation({
    mutationFn: async (body: RecordVendorWithholdingInput) => {
      unwrapEmpty(
        await api.POST('/api/v1/vendor-withholding-certificates/record', { body }),
        'catat Bukti Potong Vendor',
      );
    },
    onSettled: reload,
  });
}

export function useCancelVendorWithholding() {
  const reload = useReloadVendorWithholdings();
  return useMutation({
    mutationFn: async (billIds: string[]) => {
      unwrapEmpty(
        await api.POST('/api/v1/vendor-withholding-certificates/cancel', {
          body: { ap_bill_ids: billIds },
        }),
        'batalkan pencatatan Bukti Potong Vendor',
      );
    },
    onSettled: reload,
  });
}
