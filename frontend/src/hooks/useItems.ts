import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  api,
  type CreateItemRequest,
  type Item,
  type ItemFormOptions,
  type ItemPage,
  type UpdateItemRequest,
} from '../lib/api/client';
import { failureOf } from '../lib/api/errors';
import { type StatusAndTextSearch, recordListQuery } from '../lib/recordSearch';

const itemsQueryKey = ['items'] as const;

async function fetchItems(search: StatusAndTextSearch): Promise<ItemPage> {
  const { data, error, response } = await api.GET('/api/v1/items', {
    params: { query: recordListQuery(search) },
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'daftar Barang & Jasa');
}

// The previous page stays on screen while the next one loads, so the table does not flash.
export function useItems(search: StatusAndTextSearch) {
  return useQuery({
    queryKey: [...itemsQueryKey, search],
    queryFn: () => fetchItems(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

async function fetchItemFormOptions(): Promise<ItemFormOptions> {
  const { data, error, response } = await api.GET('/api/v1/items/form-options');
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'pilihan form Barang/Jasa');
}

// Read when a dialog opens: an Account or Tax Code made meanwhile shows up the next time.
export function useItemFormOptions() {
  return useQuery({
    queryKey: [...itemsQueryKey, 'form-options'],
    queryFn: fetchItemFormOptions,
    retry: false,
  });
}

async function createItem(body: CreateItemRequest): Promise<Item> {
  const { data, error, response } = await api.POST('/api/v1/items', { body });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'tambah Barang/Jasa');
}

interface ItemUpdate {
  id: string;
  body: UpdateItemRequest;
}

async function updateItem({ id, body }: ItemUpdate): Promise<Item> {
  const { data, error, response } = await api.PUT('/api/v1/items/{itemId}', {
    params: { path: { itemId: id } },
    body,
  });
  if (data !== undefined) {
    return data;
  }
  throw failureOf(response, error, 'ubah Barang/Jasa');
}

// Saving can move an Item between pages or out of a filter, so every page reloads, also after
// a failure: a version conflict must bring the newer data before the next try.
export function useCreateItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createItem,
    onSettled: () => queryClient.invalidateQueries({ queryKey: itemsQueryKey }),
  });
}

export function useUpdateItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateItem,
    onSettled: () => queryClient.invalidateQueries({ queryKey: itemsQueryKey }),
  });
}
