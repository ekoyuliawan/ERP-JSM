import { useCallback } from 'react';

/**
 * Makes a box that scrolls reachable by keyboard while what it holds does not fit, either way: a
 * table with no link in every row has nothing inside it to carry the focus. Returns the ref of the
 * box, whose one child holds everything in it.
 */
export function useScrollBox(label: string) {
  return useCallback(
    (box: HTMLElement | null) => {
      const content = box?.firstElementChild;
      if (!box || !content) {
        return undefined;
      }
      // A box that fits is no stop for the Tab key.
      const follow = () => {
        if (box.scrollWidth > box.clientWidth || box.scrollHeight > box.clientHeight) {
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
      watch.observe(content);
      return () => {
        watch.disconnect();
      };
    },
    [label],
  );
}
