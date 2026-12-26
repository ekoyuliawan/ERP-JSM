import { useEffect, useEffectEvent } from 'react';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';

/** Once the form is on screen, focuses the first of `names` that holds nothing. */
export function useFocusFirstEmpty<Values extends FieldValues>(
  { getValues, setFocus }: UseFormReturn<Values>,
  names: readonly Path<Values>[] | undefined,
): void {
  const focus = useEffectEvent(() => {
    const empty = names?.find((name) => getValues(name) === '');
    if (empty !== undefined) {
      setFocus(empty);
    }
  });
  useEffect(() => {
    focus();
  }, []);
}
