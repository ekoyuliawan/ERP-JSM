import { useEffect } from 'react';

/**
 * Takes a choice that is no longer offered out of what is chosen, such as a Role removed
 * elsewhere while the form was open: nothing on screen could untick it.
 */
export function useDropUnoffered(
  chosen: string[],
  offered: readonly { value: string }[] | undefined,
  onChange: (chosen: string[]) => void,
) {
  useEffect(() => {
    if (offered === undefined) {
      return;
    }
    const kept = chosen.filter((value) => offered.some((option) => option.value === value));
    if (kept.length < chosen.length) {
      onChange(kept);
    }
  }, [chosen, offered, onChange]);
}
