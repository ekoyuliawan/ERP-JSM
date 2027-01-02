import { useMemo, useSyncExternalStore } from 'react';

import { textWidth } from '../lib/textWidth';

let faces = 0;

function subscribe(changed: () => void) {
  // jsdom has no fonts to wait for.
  const fonts = 'fonts' in document ? document.fonts : undefined;
  const arrived = () => {
    faces += 1;
    changed();
  };
  fonts?.addEventListener('loadingdone', arrived);
  return () => {
    fonts?.removeEventListener('loadingdone', arrived);
  };
}

/** Changes when a font arrives, after which words measured in its stead are measured again. */
export function useFontsArrived(): number {
  return useSyncExternalStore(subscribe, () => faces);
}

/** textWidth, measured again only when the words or the font change. */
export function useTextWidth(words: readonly string[], font: string): number {
  const joined = words.join('\n');
  const arrived = useFontsArrived();
  return useMemo(
    () => textWidth(joined, font),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a font that arrived draws anew
    [joined, font, arrived],
  );
}
