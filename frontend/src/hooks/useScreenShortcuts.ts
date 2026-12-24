import { useCallback, useContext, useEffect, useState } from 'react';

import { ScreenShortcutsContext, type ShortcutList } from '../lib/shortcuts';

/**
 * Lists a screen's own shortcuts above the others while it is on the screen. `list` is the same
 * object from one render to the next, such as a constant beside the component.
 */
export function useScreenShortcuts(list: ShortcutList): void {
  const add = useContext(ScreenShortcutsContext);
  useEffect(() => add(list), [add, list]);
}

/** The lists the screens now shown have added, and how one adds its own. */
export function useScreenShortcutLists() {
  const [lists, setLists] = useState<readonly ShortcutList[]>([]);
  const add = useCallback((list: ShortcutList) => {
    setLists((shown) => [...shown, list]);
    return () => {
      setLists((shown) => shown.filter((entry) => entry !== list));
    };
  }, []);
  return [lists, add] as const;
}
