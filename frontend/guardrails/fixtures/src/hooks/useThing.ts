// Hooks may synchronise with the outside world and narrow types, but still may not call
// the network directly.
import { useEffect } from 'react';

export function useThing(raw: unknown) {
  useEffect(() => undefined, []);
  return raw as { id: string };
}

export async function loadDirect(): Promise<Response> {
  // want: no-restricted-globals
  return fetch('/api/v1/me');
}
