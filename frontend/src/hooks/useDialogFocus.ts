import { useCallback } from 'react';

/**
 * A ref for the body of a dialog: the focus goes to the first `selector` in it. Something in the
 * body that has taken the focus already keeps it, unless `over` says otherwise: AntD gives it to
 * the first field there is, filled or not.
 */
export function useDialogFocus(selector: string, { over = false } = {}) {
  return useCallback(
    (body: HTMLDivElement | null) => {
      if (body === null) {
        return;
      }
      // The dialog is not yet in the document while React commits it.
      const due = setTimeout(() => {
        if (over || !body.contains(document.activeElement)) {
          body.querySelector<HTMLElement>(selector)?.focus();
        }
      });
      return () => {
        clearTimeout(due);
      };
    },
    [selector, over],
  );
}
