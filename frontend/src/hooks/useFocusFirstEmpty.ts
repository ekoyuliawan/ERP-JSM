import { useEffect, useEffectEvent } from 'react';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';

import { focusLeftBehind } from './useActionFocus';

// What held the focus when the last navigation started, such as the link or button that asked
// for the form.
let askedFrom: Element | null = null;

/** Told of every navigation, ahead of the page it opens (appRuntime). */
export function noteNavigationFocus(): void {
  askedFrom = document.activeElement;
}

/**
 * Once the form is on screen, focuses the first of `names` that holds nothing, or the first of
 * them when each holds something. A User who moved elsewhere while the form loaded keeps their
 * place.
 */
export function useFocusFirstEmpty<Values extends FieldValues>(
  { getValues, setFocus }: UseFormReturn<Values>,
  names: readonly [Path<Values>, ...Path<Values>[]],
): void {
  const focus = useEffectEvent(() => {
    if (!focusLeftBehind() && document.activeElement !== askedFrom) {
      return;
    }
    setFocus(names.find((name) => getValues(name) === '') ?? names[0]);
  });
  useEffect(() => {
    focus();
  }, []);
}
