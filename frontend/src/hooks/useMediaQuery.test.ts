import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useMediaQueries, useMediaQuery } from './useMediaQuery';

const low = '(max-height: 760px)';

/** Makes the window, or the sheet of paper in its place, low or not, and says so. */
function mediaThat(initial: boolean) {
  let isLow = initial;
  const media = new EventTarget();
  vi.spyOn(window, 'matchMedia').mockImplementation(() =>
    Object.assign(media, {
      matches: isLow,
      media: low,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
    }),
  );
  return (next: boolean) => {
    isLow = next;
    act(() => {
      media.dispatchEvent(new Event('change'));
    });
  };
}
const says = (name: 'beforeprint' | 'afterprint') => {
  act(() => {
    window.dispatchEvent(new Event(name));
  });
};

afterEach(() => {
  window.dispatchEvent(new Event('afterprint'));
  vi.restoreAllMocks();
});

describe('ukuran jendela', () => {
  it('mengikuti jendela yang berubah', () => {
    const become = mediaThat(true);
    const { result } = renderHook(() => useMediaQuery(low));
    expect(result.current).toBe(true);

    become(false);

    expect(result.current).toBe(false);
  });

  it('tetap ukuran jendela selagi halaman digambar di kertas', () => {
    const become = mediaThat(true);
    const { result } = renderHook(() => [useMediaQuery(low), ...useMediaQueries([low])]);

    says('beforeprint');
    become(false);
    expect(result.current).toEqual([true, true]);

    become(true);
    says('afterprint');
    become(false);
    expect(result.current).toEqual([false, false]);
  });
});
