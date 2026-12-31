import { useEffect, useEffectEvent, useRef } from 'react';

import { printShortcuts, withCommand } from '../lib/shortcuts';
import { useScreenShortcuts } from './useScreenShortcuts';

/**
 * Has Ctrl P open the page's own print, through the link the returned ref is given, where printing
 * the screen would leave rows out, such as a list that is paged. While that link cannot be followed
 * the browser prints as it always does.
 */
export function usePrintKey(): React.RefObject<HTMLAnchorElement | null> {
  const link = useRef<HTMLAnchorElement>(null);
  useScreenShortcuts(printShortcuts);
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!withCommand(event) || event.key.toLowerCase() !== 'p') {
      return;
    }
    const target = link.current;
    if (target === null || target.getAttribute('aria-disabled') === 'true') {
      return;
    }
    event.preventDefault();
    target.click();
  });
  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
  return link;
}
