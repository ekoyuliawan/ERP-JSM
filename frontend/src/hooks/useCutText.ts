import { useCallback, useRef, useState } from 'react';

/**
 * How long the keyboard rests on a row before its texts are shown whole, in milliseconds. A held
 * arrow key passes a row in 30: a tooltip opened and closed on each made React give the page up
 * ("Maximum update depth exceeded").
 */
const rest = 150;

/**
 * Whether a text cut short by an ellipsis is to be shown whole: while the pointer is on it, or the
 * keyboard on its row. Returns the ref of the text, and what its tooltip is given.
 */
export function useCutText() {
  const text = useRef<HTMLElement>(null);
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const isCut = () => text.current !== null && text.current.scrollWidth > text.current.clientWidth;

  const ref = useCallback((element: HTMLElement | null) => {
    text.current = element;
    const row = element?.closest('tr');
    if (element === null || !row) {
      return;
    }
    let resting = 0;
    const leave = () => {
      window.clearTimeout(resting);
      setFocused(false);
    };
    const enter = ({ target }: FocusEvent) => {
      if (
        element.scrollWidth > element.clientWidth &&
        target instanceof Element &&
        target.matches(':focus-visible')
      ) {
        window.clearTimeout(resting);
        resting = window.setTimeout(() => {
          setFocused(true);
        }, rest);
      }
    };
    const dismiss = ({ key }: KeyboardEvent) => {
      if (key === 'Escape') {
        leave();
      }
    };
    row.addEventListener('focusin', enter);
    row.addEventListener('focusout', leave);
    row.addEventListener('keydown', dismiss);
    return () => {
      window.clearTimeout(resting);
      row.removeEventListener('focusin', enter);
      row.removeEventListener('focusout', leave);
      row.removeEventListener('keydown', dismiss);
    };
  }, []);

  return {
    ref,
    open: pointed || focused,
    onOpenChange: (open: boolean) => {
      setPointed(open && isCut());
    },
  };
}
