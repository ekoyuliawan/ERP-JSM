import { useEffect, useEffectEvent } from 'react';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';

/**
 * Once the form is on screen, focuses the first of `names` that holds nothing, or the first of
 * them when each holds something.
 */
export function useFocusFirstEmpty<Values extends FieldValues>(
  { getValues, setFocus }: UseFormReturn<Values>,
  names: readonly [Path<Values>, ...Path<Values>[]],
): void {
  const focus = useEffectEvent(() => {
    setFocus(names.find((name) => getValues(name) === '') ?? names[0]);
  });
  useEffect(() => {
    focus();
  }, []);
}
