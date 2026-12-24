import { useState } from 'react';

/**
 * A text held over `value`, the one it started from: it is there until set to undefined or until
 * `value` changes, and it does not come back when `value` changes back.
 */
export function useDraftOver(value: string): [string | undefined, (text?: string) => void] {
  const [draft, setDraft] = useState<{ text: string; of: string }>();
  if (draft !== undefined && draft.of !== value) {
    setDraft(undefined);
  }
  return [
    draft?.of === value ? draft.text : undefined,
    (text) => {
      setDraft(text === undefined ? undefined : { text, of: value });
    },
  ];
}
