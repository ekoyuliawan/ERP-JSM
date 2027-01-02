import { useMemo, useSyncExternalStore } from 'react';

import { textWidth } from '../lib/textWidth';

let faces = 0;

/**
 * Words set as the page sets them, whose box grows when a reader widens the spacing of letters or
 * words (WCAG 1.4.12).
 */
function spacingProbe() {
  const probe = document.createElement('span');
  probe.setAttribute('aria-hidden', 'true');
  // Fixed, so that standing after the page it never makes the window scroll.
  probe.style.position = 'fixed';
  probe.style.top = '0';
  probe.style.left = '0';
  probe.style.visibility = 'hidden';
  probe.style.whiteSpace = 'pre';
  probe.textContent = 'a b c d e f g h';
  document.body.append(probe);
  return probe;
}

const listeners = new Set<() => void>();
let stopWatching: (() => void) | undefined;

/** One watch for every word measured on the page. */
function watch() {
  // jsdom has no fonts to wait for.
  const fonts = 'fonts' in document ? document.fonts : undefined;
  const arrived = () => {
    faces += 1;
    listeners.forEach((changed) => {
      changed();
    });
  };
  fonts?.addEventListener('loadingdone', arrived);
  const probe = spacingProbe();
  let width: number | undefined;
  const spacing = new ResizeObserver(([entry]) => {
    const now = entry?.contentRect.width;
    // Its first report is of the width it starts with.
    if (width !== undefined && now !== width) {
      arrived();
    }
    width = now;
  });
  spacing.observe(probe);
  return () => {
    fonts?.removeEventListener('loadingdone', arrived);
    spacing.disconnect();
    probe.remove();
  };
}

function subscribe(changed: () => void) {
  listeners.add(changed);
  stopWatching ??= watch();
  return () => {
    listeners.delete(changed);
    if (listeners.size === 0) {
      stopWatching?.();
      stopWatching = undefined;
    }
  };
}

/**
 * Changes when a font arrives or the spacing of text changes, after which words are measured again.
 */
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
