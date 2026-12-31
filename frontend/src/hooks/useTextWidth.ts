import { useMemo } from 'react';

import { textWidth } from '../lib/textWidth';

/** textWidth, measured again only when the words or the font change. */
export function useTextWidth(words: readonly string[], font: string): number {
  const joined = words.join('\n');
  return useMemo(() => textWidth(joined, font), [joined, font]);
}
