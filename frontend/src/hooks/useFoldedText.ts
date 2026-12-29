import { type FocusEvent, useLayoutEffect, useRef } from 'react';

/**
 * A text area that shows one line of its text until it has the focus, and then all of it over what
 * is under it: nothing else on the form moves. Its style sheet says how it looks while folded.
 * `value` may also change under the focus without being typed, as Ctrl D and Ctrl Z do.
 */
export function useFoldedText(value: string) {
  const open = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (open.current !== null) {
      unfold(open.current);
    }
  }, [value]);
  return {
    onFocus: (event: FocusEvent<HTMLTextAreaElement>) => {
      open.current = event.currentTarget;
      unfold(event.currentTarget);
    },
    onBlur: (event: FocusEvent<HTMLTextAreaElement>) => {
      open.current = null;
      event.currentTarget.style.height = '';
      event.currentTarget.scrollTop = 0;
    },
  };
}

function unfold(input: HTMLTextAreaElement): void {
  input.style.height = '0';
  const edges = input.offsetHeight - input.clientHeight;
  input.style.height = `${String(input.scrollHeight + edges)}px`;
}
