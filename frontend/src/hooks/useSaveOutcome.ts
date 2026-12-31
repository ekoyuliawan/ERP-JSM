import { useRouter } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';

/** What a document's form did before it opened the document's page. */
export type SaveOutcome = 'saved' | 'submitted';

/** The words about a document just posted or approved, and its id to open it again. */
export interface QueueNotice {
  message: string;
  fromId: string;
}

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Set by the form that leads to a document's page, which says it once. */
    saveOutcome?: SaveOutcome | undefined;
    /** Said once by the page a save or a removal led to, in its own words. */
    notice?: string | undefined;
    /** What was done before the page opened the next one waiting, said by that page. */
    queueNotice?: QueueNotice | undefined;
  }
}

/**
 * What the page that led here left in the history entry under `key`. It is read once and taken
 * out of the entry, so neither a reload nor the way back here says it again.
 */
function useArrivalState<Key extends 'saveOutcome' | 'notice' | 'queueNotice'>(key: Key) {
  const { history } = useRouter();
  const arrived = useState(() => history.location.state[key]);
  useEffect(() => {
    const { href, state } = history.location;
    if (state[key] !== undefined) {
      history.replace(href, { ...state, [key]: undefined });
    }
  }, [history, key]);
  return arrived;
}

/** What was posted or approved on the way here, until `forget` is called. */
export function useQueueNotice() {
  const [notice, setNotice] = useArrivalState('queueNotice');
  const forget = useCallback(() => {
    setNotice(undefined);
  }, [setNotice]);
  return { notice, forget };
}

/** The notice the page that led here left, until `forget` is called. */
export function useArrivalNotice() {
  const [notice, setNotice] = useArrivalState('notice');
  const forget = useCallback(() => {
    setNotice(undefined);
  }, [setNotice]);
  return { notice, forget };
}

/** What the form that led to this page saved, until `forget` is called. */
export function useSaveOutcome() {
  const [outcome, setOutcome] = useArrivalState('saveOutcome');
  const forget = useCallback(() => {
    setOutcome(undefined);
  }, [setOutcome]);
  return { outcome, forget };
}
