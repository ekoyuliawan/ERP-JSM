import { useRouter, useRouterState } from '@tanstack/react-router';
import { useState } from 'react';

import type { Destination } from '../lib/sourceDocuments';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Marks a form asked for on the address it is already on; each asking has its own mark. */
    startedOver?: number | undefined;
  }
}

/**
 * `to` as a new document is asked for. To the router the address already open is no navigation at
 * all, so the form there would stay as it is: marked, it is one, which asks about unsaved input and
 * then starts the form over (useStartOverKey).
 */
export function useStartOver(): (to: Destination) => Destination {
  const router = useRouter();
  return (to) =>
    router.buildLocation(to).href === router.state.location.href
      ? {
          ...to,
          // Back leads where it led before: there is one form, not two.
          replace: true,
          state: (previous) => ({ ...previous, startedOver: Date.now() }),
        }
      : to;
}

/** The key of the page on screen: a new one for each form asked for again. */
export function useStartOverKey(): number | undefined {
  const asked = useRouterState({ select: (state) => state.location.state.startedOver });
  // Kept once another page is open: leaving must not start the form being left over.
  const [key, setKey] = useState(asked);
  if (asked !== undefined && asked !== key) {
    setKey(asked);
  }
  return key;
}
