import { useEffect, useState } from 'react';

/**
 * For a dialog that is taken away as it closes, which AntD's Modal does not see as closing: gives
 * the focus back to what had it when the dialog opened, or to the page's content once that has
 * left the page.
 */
export function useReturnFocus() {
  // Read while the dialog is first rendered, before anything in it takes the focus.
  const [opener] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      const target =
        opener instanceof HTMLElement && opener.isConnected
          ? opener
          : document.querySelector('main');
      target?.focus({ preventScroll: true });
    },
    [opener],
  );
}
