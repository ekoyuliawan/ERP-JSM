import { createContext } from 'react';

/** A question about the page open now, and its answer. */
export interface HelpEntry {
  question: string;
  answer: string;
}

/** How the page open now tells Bantuan what to answer; answers how to take it back. */
export const PageHelpContext = createContext<(entries: readonly HelpEntry[]) => () => void>(
  () => () => undefined,
);
