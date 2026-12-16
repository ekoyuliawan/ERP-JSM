import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type CreateItemRequest,
  type Item,
  type ItemFormOptions,
  type ItemPage,
  type UpdateItemRequest,
} from '../lib/api/client';
import { unwrap } from '../lib/api/errors';
import { invalidateEntity, queryKeys } from '../lib/queryKeys';
import { type StatusAndTextSearch, recordListQuery } from '../lib/recordSearch';

async function fetchItems(search: StatusAndTextSearch): Promise<ItemPage> {
  return unwrap(
    await api.GET('/api/v1/items', { params: { query: recordListQuery(search) } }),
    'daftar Barang & Jasa',
  );
}

// The previous page stays on screen while the next one loads, so the table does not flash.
export function useItems(search: StatusAndTextSearch) {
  return useQuery({
    queryKey: queryKeys.items.list(search),
    queryFn: () => fetchItems(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchItemFormOptions(): Promise<ItemFormOptions> {
  return unwrap(await api.GET('/api/v1/items/form-options'), 'pilihan form Barang/Jasa');
}

// Saving an Account or Tax Code reloads these choices (lib/queryKeys).
export function useItemFormOptions() {
  return useQuery({
    queryKey: queryKeys.items.formOptions,
    queryFn: fetchItemFormOptions,
    retry: false,
  });
}

async function createItem(body: CreateItemRequest): Promise<Item> {
  return unwrap(await api.POST('/api/v1/items', { body }), 'tambah Barang/Jasa');
}

interface ItemUpdate {
  id: string;
  body: UpdateItemRequest;
}

async function updateItem({ id, body }: ItemUpdate): Promise<Item> {
  return unwrap(
    await api.PUT('/api/v1/items/{itemId}', { params: { path: { itemId: id } }, body }),
    'ubah Barang/Jasa',
  );
}

// Saving can move an Item between pages or out of a filter, so every page reloads, also after
// a failure: a version conflict must bring the newer data before the next try.
export function useCreateItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createItem,
    onSettled: () => invalidateEntity(queryClient, 'items'),
  });
}

export function useUpdateItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateItem,
    onSettled: () => invalidateEntity(queryClient, 'items'),
  });
}
