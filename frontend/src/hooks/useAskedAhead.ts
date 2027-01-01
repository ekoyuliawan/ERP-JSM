import { createContext, useContext } from 'react';

/** Whether the form around was opened only once what its Draf is read against was answered. */
export const AskedAhead = createContext(false);

/**
 * For a query a form waits for before it opens: its parts read the answer that is there, a
 * failure too. One that asked again as it is drawn would take the message of a failure away, and
 * bring it back once the buttons are on screen (#749). Coba lagi and another Pelanggan or date
 * still ask.
 */
export function useAskedAhead() {
  return useContext(AskedAhead) ? { refetchOnMount: false, retryOnMount: false } : {};
}
