import { useEffect } from 'react';

/**
 * For a dialog that is taken away as it closes, which AntD's Modal does not see as closing: gives
 * the focus back to what had it when the dialog opened, when that is still on the page.
 */
export function useReturnFocus() {
  useEffect(() => {
    const opener = document.activeElement;
    return () => {
      if (opener instanceof HTMLElement) {
        opener.focus();
      }
    };
  }, []);
}
