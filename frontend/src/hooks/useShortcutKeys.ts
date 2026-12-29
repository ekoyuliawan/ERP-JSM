import { useEffect, useEffectEvent } from 'react';

import { isMac } from '../lib/shortcuts';

// Where "?" is a character being typed. A checkbox or radio button takes none.
export const typedInto =
  'input:not([type="checkbox"], [type="radio"]), textarea, [contenteditable]:not([contenteditable="false"])';

/** Runs `search` on Ctrl K (Cmd K on a Mac), from anywhere, and `list` on "?" outside a field. */
export function useShortcutKeys({ search, list }: { search: () => void; list: () => void }): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const [command, other] = isMac()
      ? [event.metaKey, event.ctrlKey]
      : [event.ctrlKey, event.metaKey];
    // AltGr arrives as Ctrl with Alt, and types a character.
    if (other || event.altKey) {
      return;
    }
    // With Shift it is another chord, such as the web console of Firefox.
    if (command && !event.shiftKey && event.key.toLowerCase() === 'k') {
      // The browser's own Ctrl K goes to its address bar.
      event.preventDefault();
      search();
    } else if (
      !command &&
      event.key === '?' &&
      !(event.target instanceof Element && event.target.closest(typedInto) !== null)
    ) {
      event.preventDefault();
      list();
    }
  });
  useEffect(() => {
    // Ahead of the element with the focus, so no field or popup can keep the key to itself.
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
    };
  }, []);
}
