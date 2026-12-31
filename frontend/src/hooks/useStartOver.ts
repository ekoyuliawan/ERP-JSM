import { useRouter, useRouterState } from '@tanstack/react-router';
import { useState } from 'react';

import type { Destination } from '../lib/sourceDocuments';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** When a form was asked for on the address it was already on. */
    startedOver?: number | undefined;
  }
}

/**
 * `to` as a new document is asked for. To the router the address already open is no navigation at
 * all, so the form there would stay as it is: marked, it is one, which asks about unsaved input and
 * then starts the form over (useStartOverKey). Only a new document's address ends in /new: any
 * other page asked for again stays as it is.
 */
export function useStartOver(): (to: Destination) => Destination {
  const router = useRouter();
  return (to) => {
    const { pathname, href } = router.buildLocation(to);
    return pathname.endsWith('/new') && href === router.state.location.href
      ? {
          ...to,
          // Back leads where it led before: there is one form, not two.
          replace: true,
          state: (previous) => ({ ...previous, startedOver: Date.now() }),
        }
      : to;
  };
}

/** The key of the page on screen: a new one for each form asked for again. */
export function useStartOverKey(): number | undefined {
  const asked = useRouterState({ select: (state) => state.location.state.startedOver });
  // It only moves forward. Leaving for another page, or going back to an entry with an older mark,
  // must not start the page being left over: the address changes before the page does.
  const [key, setKey] = useState(asked);
  if (asked !== undefined && (key === undefined || asked > key)) {
    setKey(asked);
  }
  return key;
}
