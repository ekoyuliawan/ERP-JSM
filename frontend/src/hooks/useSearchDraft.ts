import { useEffect, useEffectEvent, useState } from 'react';

/** How long typing pauses before the word is searched. */
const searchDelay = 300;

/**
 * What stands in a search box whose word is kept in the address: it is searched once the typing
 * pauses (unless not `live`), or at once with `send`, and a word that comes from elsewhere, such as Back, replaces it.
 */
export function useSearchDraft(word: string, search: (word: string) => void, live = true) {
  const [state, setState] = useState({ draft: word, sent: word, seen: word });
  // Taken while drawing, so an outside change never shows the old word first. Our own word coming
  // back is no change, even when more has been typed since.
  if (word !== state.seen) {
    setState({
      draft: word === state.sent ? state.draft : word,
      sent: word,
      seen: word,
    });
  }
  const { draft, sent } = state;
  const send = (next: string) => {
    setState((current) => ({ ...current, draft: next, sent: next }));
    if (next !== sent) {
      search(next);
    }
  };
  const pause = useEffectEvent(() => {
    send(draft);
  });
  useEffect(() => {
    if (!live || draft === sent) {
      return;
    }
    const timer = setTimeout(pause, searchDelay);
    return () => {
      clearTimeout(timer);
    };
  }, [draft, sent, live]);
  return {
    draft,
    type: (next: string) => {
      setState((current) => ({ ...current, draft: next }));
    },
    send,
  };
}
