import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type ListRoom, type ViewedColumn, useListView } from './useListView';

const columns = [
  { key: 'customer', width: 192, always: true },
  { key: 'tax', width: 150, yields: 1 },
  { key: 'date', width: 170, yields: 2 },
  { key: 'total', width: 140, always: true },
] as const;

/** What the words of a page need, by column: a date of 110 beside a party and its Total of 330. */
const page: Record<string, number> = { customer: 190, tax: 100, date: 110, total: 140 };
/** A page whose party takes 100 more, which leaves the date no room. */
const longer: Record<string, number> = { ...page, customer: 290 };

const room = (need: Record<string, number> | undefined, inside = 500): ListRoom => ({
  inside,
  outside: inside,
  need: need && ((key) => need[key] ?? 0),
});

/** The room of a page, and the columns the list has from then on, where they changed. */
type Given = ListRoom & { held?: readonly ViewedColumn[] };

/** The list in a window too narrow for the longest its columns may hold. */
const narrow = (first: Given, held: readonly ViewedColumn[] = columns) =>
  renderHook((given: Given) => useListView('uji', given.held ?? held, 0, given), {
    initialProps: first,
  });

/** As sorted by the date: the column the rows stand in order of does not give way (#765). */
const byDate = columns.map((column) =>
  column.key === 'date' ? { key: column.key, width: column.width } : column,
);

const shown = ({ current }: ReturnType<typeof narrow>['result']) =>
  columns.flatMap(({ key }) => (current.shows(key) ? [key] : []));

beforeEach(() => {
  vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
    Object.assign(new EventTarget(), {
      matches: true,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
    }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('kolom yang muat oleh isi halaman (#805)', () => {
  it('tampil, yang paling akhir mengalah lebih dulu, selama tidak ada yang terpotong', () => {
    const { result } = narrow(room(page));

    expect(shown(result)).toEqual(['customer', 'date', 'total']);
  });

  it('tampil semua bila semuanya muat', () => {
    const { result } = narrow(room(page, 540));

    expect(shown(result)).toEqual(['customer', 'tax', 'date', 'total']);
  });

  it('pergi bila halaman berikutnya butuh tempatnya, dan tidak datang lagi', () => {
    const { result, rerender } = narrow(room(page));

    rerender(room(longer));
    expect(shown(result)).toEqual(['customer', 'total']);

    rerender(room(page));
    expect(shown(result)).toEqual(['customer', 'total']);
  });

  it('dipertimbangkan lagi bila jendelanya berubah', () => {
    const { result, rerender } = narrow(room(longer));

    rerender(room(page, 520));

    expect(shown(result)).toEqual(['customer', 'date', 'total']);
  });

  it('tetap selagi halaman berikutnya dimuat', () => {
    const { result, rerender } = narrow(room(page));

    rerender(room(undefined));

    expect(shown(result)).toEqual(['customer', 'date', 'total']);
  });

  it('tidak mengalahkan kolom yang disembunyikan User', () => {
    const { result } = narrow(room(page));

    act(() => {
      result.current.show('date', false);
    });

    expect(shown(result)).toEqual(['customer', 'tax', 'total']);
  });

  it('diputuskan lagi bila urutan mengganti kolom yang boleh mengalah', () => {
    const { result, rerender } = narrow(room(page), byDate);
    expect(shown(result)).toEqual(['customer', 'date', 'total']);

    // Sorted by another column, the date gives way again, and the page still has room for it.
    rerender({ ...room(page), held: columns });

    expect(shown(result)).toEqual(['customer', 'date', 'total']);
  });
});
