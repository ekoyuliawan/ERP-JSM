import { useRouter } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';

/** What a document's form did before it opened the document's page. */
export type SaveOutcome = 'saved' | 'submitted';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Set by the form that leads to a document's page, which says it once. */
    saveOutcome?: SaveOutcome | undefined;
    /** Said once by the page a save or a removal led to, in its own words. */
    notice?: string | undefined;
  }
}

/** The notice the page that led here left, taken out of the history entry once read. */
export function useArrivalNotice(): string | undefined {
  const { history } = useRouter();
  const [notice] = useState(() => history.location.state.notice);
  useEffect(() => {
    const { href, state } = history.location;
    if (state.notice !== undefined) {
      history.replace(href, { ...state, notice: undefined });
    }
  }, [history]);
  return notice;
}

/**
 * What the form that led to this page saved, until `forget` is called. It is read once and taken
 * out of the history entry, so neither a reload nor the way back here says it again.
 */
export function useSaveOutcome() {
  const { history } = useRouter();
  const [outcome, setOutcome] = useState(() => history.location.state.saveOutcome);
  useEffect(() => {
    const { href, state } = history.location;
    if (state.saveOutcome !== undefined) {
      history.replace(href, { ...state, saveOutcome: undefined });
    }
  }, [history]);
  const forget = useCallback(() => {
    setOutcome(undefined);
  }, []);
  return { outcome, forget };
}
