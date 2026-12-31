import { useCallback, useSyncExternalStore } from 'react';

import { isPrinting } from './usePrinting';

/** What each query last answered on screen. */
const onScreen = new Map<string, boolean>();

/**
 * Whether `query` matches the window, also while the page is drawn for paper. A sheet has another
 * size than the window, and Chrome counts the sheets before React hears of it: rows that grew after
 * that count, on a laptop's low window, once left the last ones of a report off the paper (#645).
 */
function matches(query: string): boolean {
  const known = isPrinting() ? onScreen.get(query) : undefined;
  if (known !== undefined) {
    return known;
  }
  const answer = window.matchMedia(query).matches;
  onScreen.set(query, answer);
  return answer;
}

/** Whether the viewport matches a media query, followed as it changes. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', onChange);
      return () => {
        media.removeEventListener('change', onChange);
      };
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => matches(query));
}

/** Which of the media queries the viewport matches, in their order, followed as it changes. */
export function useMediaQueries(queries: readonly string[]): readonly boolean[] {
  // One string stands for the queries, and one for the answers, so both compare by value.
  const asked = queries.join('\n');
  const each = useCallback(
    () => (asked === '' ? [] : asked.split('\n').map((query) => window.matchMedia(query))),
    [asked],
  );
  const subscribe = useCallback(
    (onChange: () => void) => {
      const lists = each();
      for (const media of lists) {
        media.addEventListener('change', onChange);
      }
      return () => {
        for (const media of lists) {
          media.removeEventListener('change', onChange);
        }
      };
    },
    [each],
  );
  const matched = useSyncExternalStore(subscribe, () =>
    asked === ''
      ? ''
      : asked
          .split('\n')
          .map((query) => String(matches(query)))
          .join('\n'),
  );
  return matched.split('\n').map((answer) => answer === 'true');
}
