import { useEffect, useState } from 'react';

/**
 * For a dialog that is taken away as it closes, which AntD's Modal does not see as closing: gives
 * the focus back to what had it when the dialog opened, or to the page's content once that has
 * left the page. A dialog that another one hands over to names what opened the first instead.
 * `onlyIfLost` is for what stands beside the page: the focus the User has since taken elsewhere
 * stays there.
 */
export function useReturnFocus(openedBy?: Element, onlyIfLost = false) {
  // Read while the dialog is first rendered, before anything in it takes the focus.
  const [opener] = useState(() => openedBy ?? document.activeElement);
  useEffect(
    () => () => {
      if (onlyIfLost && document.activeElement !== document.body) {
        return;
      }
      const target =
        opener instanceof HTMLElement && opener.isConnected
          ? opener
          : document.querySelector('main');
      target?.focus({ preventScroll: true });
    },
    [opener, onlyIfLost],
  );
}
