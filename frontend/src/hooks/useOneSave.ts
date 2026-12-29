import { useRef } from 'react';

/**
 * Runs a save unless one is still on its way: two presses of Ctrl S, or Enter twice, would
 * otherwise send the record twice, which the server refuses the second time.
 */
export function useOneSave(save: () => Promise<unknown>): () => void {
  const sending = useRef(false);
  return () => {
    if (sending.current) {
      return;
    }
    sending.current = true;
    void save().finally(() => {
      sending.current = false;
    });
  };
}
