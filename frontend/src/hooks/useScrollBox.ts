import { useCallback } from 'react';

/**
 * Makes a box that scrolls reachable by keyboard while what it holds does not fit, either way: a
 * table with no link in every row has nothing inside it to carry the focus. Returns the ref of the
 * box, whose one child holds everything in it. `holdsStop` where a row of it is a stop of the Tab
 * key: the box is then none of its own, as a list's is not.
 */
export function useScrollBox(label: string, holdsStop = false) {
  return useCallback(
    (box: HTMLElement | null) => {
      const content = box?.firstElementChild;
      if (!box || !content) {
        return undefined;
      }
      // A box that fits is no stop for the Tab key.
      const follow = () => {
        if (box.scrollWidth > box.clientWidth || box.scrollHeight > box.clientHeight) {
          box.tabIndex = holdsStop ? -1 : 0;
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
    [label, holdsStop],
  );
}
