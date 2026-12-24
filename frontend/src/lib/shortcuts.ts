// The keyboard shortcuts of the application. The list the "?" key opens reads them from here: a
// shortcut is added to it by the change that makes it work.
import { createContext } from 'react';

import { messages } from './messages';

const text = messages.shortcuts;

export interface Shortcut {
  /** Each a key or a chord, as printed on the keyboard. */
  keys: readonly string[];
  does: string;
}

export interface ShortcutList {
  title: string;
  shortcuts: readonly Shortcut[];
}

/** Whether shortcuts take Cmd here rather than Ctrl. */
export function isMac(): boolean {
  return /Mac|iPhone|iPad/.test(navigator.userAgent);
}

/** The chord that opens the search: as printed on the keyboard, and as ARIA writes it. */
export function searchKeys() {
  return isMac() ? { label: 'Cmd K', aria: 'Meta+K' } : { label: 'Ctrl K', aria: 'Control+K' };
}

/** The shortcuts that work on every page of the shell. */
export function shortcutsAnywhere(): ShortcutList {
  return {
    title: text.anywhere,
    shortcuts: [
      { keys: [searchKeys().label], does: text.search },
      { keys: ['?'], does: text.list },
      { keys: ['Esc'], does: text.close },
    ],
  };
}

/** How the screen open now tells the list which shortcuts are its own; answers how to take them back. */
export const ScreenShortcutsContext = createContext<(list: ShortcutList) => () => void>(
  () => () => undefined,
);
