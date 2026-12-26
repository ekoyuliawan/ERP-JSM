import { useState } from 'react';

/**
 * What a lookup by id last found. A choice not yet saved leaves the choices once someone
 * deactivates it, and nothing else the form holds knows it.
 */
export function useLastFound<Found>(id: string, found: Found | undefined): Found | undefined {
  const [last, setLast] = useState({ id, found });
  if (found !== undefined && (last.id !== id || last.found !== found)) {
    setLast({ id, found });
  }
  return found ?? (last.id === id ? last.found : undefined);
}
