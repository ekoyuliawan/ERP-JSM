import { useCallback, useContext, useEffect, useState } from 'react';

import { type HelpEntry, PageHelpContext } from '../lib/pageHelp';
import { ScreenShortcutsContext, type ShortcutList } from '../lib/shortcuts';

/**
 * Lists a screen's own shortcuts above the others while it is on the screen. `list` is the same
 * object from one render to the next, such as a constant beside the component; none while the
 * screen has none to add.
 */
export function useScreenShortcuts(list: ShortcutList | undefined): void {
  const add = useContext(ScreenShortcutsContext);
  useEffect(() => (list === undefined ? undefined : add(list)), [add, list]);
}

/** Has Bantuan answer for the page on the screen. `entries` is the same from one render to the next. */
export function usePageHelp(entries: readonly HelpEntry[]): void {
  const add = useContext(PageHelpContext);
  useEffect(() => add(entries), [add, entries]);
}

/** What the screens now shown have added, and how one adds its own. */
function useAdded<Added>() {
  const [added, setAdded] = useState<readonly Added[]>([]);
  const add = useCallback((one: Added) => {
    setAdded((shown) => [...shown, one]);
    return () => {
      setAdded((shown) => shown.filter((entry) => entry !== one));
    };
  }, []);
  return [added, add] as const;
}

export function useScreenShortcutLists() {
  return useAdded<ShortcutList>();
}

export function usePageHelpLists() {
  return useAdded<readonly HelpEntry[]>();
}
