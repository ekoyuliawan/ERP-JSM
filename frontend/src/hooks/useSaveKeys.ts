import { useEffect, useEffectEvent } from 'react';

import { withCommand } from '../lib/shortcuts';

interface SaveActions {
  save: () => void;
  /** Left out for a User who may not submit. */
  submit?: (() => void) | undefined;
}

/**
 * Runs `save` on Ctrl S and `submit` on Ctrl Enter (Cmd on a Mac) from anywhere on the page but a
 * dialog.
 */
export function useSaveKeys({ save, submit }: SaveActions): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    if (!withCommand(event) || (key !== 's' && key !== 'enter')) {
      return;
    }
    // The browser would save the page, or press the button with the focus.
    event.preventDefault();
    event.stopPropagation();
    const focused = document.activeElement;
    if (event.repeat || focused?.closest('[role="dialog"]')) {
      return;
    }
    // A date still being typed, or a number not yet laid out, is taken as the field is left.
    if (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) {
      focused.blur();
      focused.focus();
    }
    (key === 's' ? save : submit)?.();
  });
  useEffect(() => {
    // Ahead of the element with the focus, so no open list takes Ctrl Enter for its choice.
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
    };
  }, []);
}
