import { useCallback, useSyncExternalStore } from 'react';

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
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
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
    each()
      .map(({ matches }) => String(matches))
      .join('\n'),
  );
  return matched.split('\n').map((answer) => answer === 'true');
}
