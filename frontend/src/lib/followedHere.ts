import type { MouseEvent } from 'react';

/**
 * A link's click handler. A click that opens the link elsewhere leaves this page, and the menu, as
 * they are.
 */
export function whenFollowedHere(onFollow: () => void) {
  return (event: MouseEvent) => {
    if (
      event.button === 0 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey
    ) {
      onFollow();
    }
  };
}
