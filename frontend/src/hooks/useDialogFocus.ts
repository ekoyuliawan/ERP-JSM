import { useCallback } from 'react';

/**
 * A ref for the body of a dialog: the focus goes to the first `selector` in it, unless something
 * in it has taken the focus already.
 */
export function useDialogFocus(selector: string) {
  return useCallback(
    (body: HTMLDivElement | null) => {
      if (body === null) {
        return;
      }
      // The dialog is not yet in the document while React commits it.
      const due = setTimeout(() => {
        if (!body.contains(document.activeElement)) {
          body.querySelector<HTMLElement>(selector)?.focus();
        }
      });
      return () => {
        clearTimeout(due);
      };
    },
    [selector],
  );
}
