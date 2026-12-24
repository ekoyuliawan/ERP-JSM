import { useEffect, useRef } from 'react';

// A Select or a menu says it is open with aria-expanded; DateInput marks its own input.
const openPopup = '[aria-expanded="true"], [data-calendar-open="true"]';

/**
 * Whether a list of choices, a calendar or a menu was open when the pointer last went down: that
 * click is spent on closing it. Read before the popup's own listener closes it, which holds as
 * this one, set up with the page, comes first.
 */
export function usePopupAtPointerDown() {
  const wasOpen = useRef(false);
  useEffect(() => {
    const note = () => {
      wasOpen.current = document.querySelector(openPopup) !== null;
    };
    window.addEventListener('pointerdown', note, true);
    return () => {
      window.removeEventListener('pointerdown', note, true);
    };
  }, []);
  return wasOpen;
}
