import { useCallback } from 'react';

/**
 * Makes the box a table scrolls in reachable by keyboard while its columns do not fit (#238): a
 * table with no link in every row has nothing inside it to carry the focus, and AntD gives the box
 * none. Returns the ref of an element around the table.
 */
export function useScrollRegion(label: string) {
  return useCallback(
    (around: HTMLElement | null) => {
      const table = around?.querySelector('tbody')?.closest('table');
      const box = table?.parentElement;
      if (!table || !box) {
        return undefined;
      }
      // A box that fits is no stop for the Tab key.
      const follow = () => {
        if (box.scrollWidth > box.clientWidth) {
          box.tabIndex = 0;
          box.setAttribute('role', 'group');
          box.setAttribute('aria-label', label);
        } else {
          box.removeAttribute('tabindex');
          box.removeAttribute('role');
          box.removeAttribute('aria-label');
        }
      };
      const watch = new ResizeObserver(follow);
      watch.observe(box);
      watch.observe(table);
      return () => {
        watch.disconnect();
      };
    },
    [label],
  );
}
