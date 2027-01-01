import { useEffect } from 'react';

/** What answers the arrows itself, or stands over the page: the key is left to it. */
const ownsArrows =
  'input, textarea, select, nav, aside, [contenteditable="true"], [aria-haspopup], [role="menu"], [role="listbox"], [role="radiogroup"], [role="dialog"], [role="grid"], .ant-popover, .ant-dropdown';

/**
 * ↓ on a list just opened goes to the first row, as its foot says the arrows move among them
 * (#711): with the focus anywhere but in an isian, a menu, a dialog or a panel. PageDown and Spasi
 * still scroll.
 */
export function useFirstRowKey(scrollerId: string, present: boolean): void {
  useEffect(() => {
    if (!present) {
      return;
    }
    const choose = (event: KeyboardEvent) => {
      const focused = document.activeElement;
      const box = document.getElementById(scrollerId);
      if (
        event.key !== 'ArrowDown' ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        box === null ||
        // The table moves among its own rows.
        box.contains(focused) ||
        focused?.closest(ownsArrows) !== null ||
        document.querySelector('[aria-modal="true"]') !== null
      ) {
        return;
      }
      const first = box.querySelector<HTMLElement>('[data-row-stop][tabindex="0"]');
      if (first === null) {
        return;
      }
      // Before useScrollKeys, which would take the focus to the box and scroll it.
      event.preventDefault();
      first.focus({ preventScroll: true });
      first.closest('tr')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    window.addEventListener('keydown', choose, { capture: true });
    return () => {
      window.removeEventListener('keydown', choose, { capture: true });
    };
  }, [scrollerId, present]);
}
