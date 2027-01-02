import { useCallback, useRef, useState } from 'react';

/**
 * How long the keyboard rests on a row before its texts are shown whole, in milliseconds. A held
 * arrow key passes a row in 30: a tooltip opened and closed on each made React give the page up
 * ("Maximum update depth exceeded").
 */
const rest = 150;

/**
 * Whether a text cut short by an ellipsis is to be shown whole: while the pointer is on it, or the
 * keyboard on its row. Returns the ref of the text, and what its tooltip is given. A stop marked
 * `data-own-words` shows its own words, so the row's other texts stay shut while it has the focus.
 *
 * `measured` also tells whether that text is cut now, for one that takes the focus only then.
 * `more` shows it also while nothing is cut; with `ownOnly`, for the pointer and its own stop
 * alone.
 */
export function useCutText(measured?: string, more = false, ownOnly = false) {
  const text = useRef<HTMLElement>(null);
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [cut, setCut] = useState(false);
  const isCut = () => text.current !== null && text.current.scrollWidth > text.current.clientWidth;

  const ref = useCallback(
    (element: HTMLElement | null) => {
      text.current = element;
      if (element === null) {
        return;
      }
      let sizes: ResizeObserver | undefined;
      if (measured !== undefined) {
        sizes = new ResizeObserver(() => {
          setCut(element.scrollWidth > element.clientWidth);
        });
        sizes.observe(element);
      }
      const row = element.closest('tr');
      if (!row) {
        return () => sizes?.disconnect();
      }
      let resting = 0;
      const leave = () => {
        window.clearTimeout(resting);
        setFocused(false);
      };
      const enter = ({ target }: FocusEvent) => {
        if (
          target instanceof Element &&
          (element.scrollWidth > element.clientWidth ||
            (more && (!ownOnly || target.hasAttribute('data-own-words')))) &&
          target.matches(':focus-visible') &&
          (target.contains(element) || !target.hasAttribute('data-own-words'))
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
        sizes?.disconnect();
        window.clearTimeout(resting);
        row.removeEventListener('focusin', enter);
        row.removeEventListener('focusout', leave);
        row.removeEventListener('keydown', dismiss);
      };
      // Attached anew for other words: a box of the same size tells a ResizeObserver nothing.
    },
    [measured, more, ownOnly],
  );

  return {
    ref,
    cut,
    open: pointed || focused,
    onOpenChange: (open: boolean) => {
      setPointed(open && (more || isCut()));
    },
  };
}
