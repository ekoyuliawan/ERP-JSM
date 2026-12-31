import { createContext } from 'react';

/** A question about the page open now, and its answer. */
export interface HelpEntry {
  question: string;
  answer: string;
}

/** Opens Bantuan, from a page that names it beside what it is about. */
export const OpenHelpContext = createContext<() => void>(() => undefined);

/** How the page open now tells Bantuan what to answer; answers how to take it back. */
export const PageHelpContext = createContext<(entries: readonly HelpEntry[]) => () => void>(
  () => () => undefined,
);
