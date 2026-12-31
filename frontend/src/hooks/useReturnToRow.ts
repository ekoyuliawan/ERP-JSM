import { type LinkOptions, useLocation, useRouter } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { workScrollerId } from '../lib/pageScroller';
import { focusLeftBehind } from './useActionFocus';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Set by a link that goes back to a list, as the trail's does. */
    returning?: boolean | undefined;
  }
}

type History = ReturnType<typeof useRouter>['history'];

/** What one app remembers of the way back to its lists. */
interface Ways {
  /** The row last opened on each list, by the list's path. */
  opened: Map<string, string>;
  /** The filters and page each list was last seen at, by its path. */
  seen: Map<string, LinkOptions['search']>;
  /** Whether the browser's Back or Forward brought the page now shown. */
  travelled: boolean;
}

const apps = new WeakMap<History, Ways>();

function waysOf(history: History): Ways {
  let ways = apps.get(history);
  if (ways === undefined) {
    ways = { opened: new Map(), seen: new Map(), travelled: false };
    apps.set(history, ways);
  }
  return ways;
}

/** Told of every move through the history (appRuntime). */
export function noteArrival(history: History, move: string): void {
  // A replaced entry, such as a changed filter, is not a way of arriving.
  if (move !== 'REPLACE') {
    waysOf(history).travelled = move !== 'PUSH';
  }
}

/**
 * The search of the list at `pathname` as the User left it, for a link back to it; none for a list
 * not seen yet, which opens as it does from the menu.
 */
export function useListAsLeft(pathname: string): LinkOptions['search'] {
  const { history } = useRouter();
  return waysOf(history).seen.get(pathname);
}

/** Tells that the User opened the record of the row `id` of the list now shown. */
export function useRememberRow() {
  const { history } = useRouter();
  return useCallback(
    (id: string) => {
      waysOf(history).opened.set(history.location.pathname, id);
    },
    [history],
  );
}

/**
 * Notes the list on screen as it is seen. On the way back to it, by the browser or by the trail, puts the focus on the row whose record
 * the User had opened, once the rows are `loaded`. A list reached any other way, or without that
 * row, keeps the focus where it is.
 */
export function useReturnToRow(loaded: boolean): void {
  const router = useRouter();
  const { history } = router;
  const location = useLocation();
  useEffect(() => {
    waysOf(history).seen.set(location.pathname, location.search);
  }, [history, location]);
  const [wanted] = useState(() => {
    const { opened, travelled } = waysOf(history);
    return travelled || history.location.state.returning === true
      ? opened.get(history.location.pathname)
      : undefined;
  });
  // Once: the rows loaded again later leave the focus where the User has it by then.
  const done = useRef(false);
  useEffect(() => {
    if (!loaded || wanted === undefined || done.current) {
      return;
    }
    const land = () => {
      if (done.current) {
        return;
      }
      done.current = true;
      const links = document
        .getElementById(workScrollerId)
        ?.querySelectorAll<HTMLElement>('[data-row-stop]');
      const link = [...(links ?? [])].find(({ dataset }) => dataset.rowStop === wanted);
      if (link !== undefined && focusLeftBehind()) {
        link.focus({ preventScroll: true });
        link.closest('tr')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    };
    // The router puts a page it has drawn at its top, or where it was left, and tells of that
    // afterwards. The row is brought into view after it, which rows at hand would come before.
    const { location, resolvedLocation } = router.state;
    if (resolvedLocation?.href === location.href) {
      land();
      return;
    }
    return router.subscribe('onRendered', land);
  }, [router, loaded, wanted]);
}
