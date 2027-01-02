import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ListColumn } from '../components/documentColumns';
import { useColumnNeed } from './useFittedColumns';

const columns: ListColumn<{ id: string }>[] = [
  { key: 'count', title: 'Jumlah', width: 'count', render: ({ id }) => id },
];

const needOf = (isPlaceholderData: boolean) =>
  renderHook(() => useColumnNeed(columns, { data: { items: [{ id: '1' }] }, isPlaceholderData }))
    .result.current;

describe('lebar yang dibutuhkan isi halaman (#805)', () => {
  it('diukur dari baris halaman ini', () => {
    expect(needOf(false)?.('count')).toBeGreaterThan(0);
  });

  // The page of the queue before, kept meanwhile, once decided which columns the next one lacks.
  it('tidak diukur dari halaman sebelumnya yang masih ditahan', () => {
    expect(needOf(true)).toBeUndefined();
  });
});
