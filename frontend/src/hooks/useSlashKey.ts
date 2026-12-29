import { useEffect, useEffectEvent } from 'react';

import { typedInto } from './useShortcutKeys';

/** Moves to the field `id` names on "/", outside a field and a dialog. */
export function useSlashKey(id: string): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    // AltGr arrives as Ctrl with Alt, and types a character.
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const { target } = event;
    if (target instanceof Element && target.closest(`${typedInto}, [role="dialog"]`) !== null) {
      return;
    }
    event.preventDefault();
    document.getElementById(id)?.focus();
  });
  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
