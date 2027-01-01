import { useEffect, useEffectEvent } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';

import { firstLinePath, isBlankLine, linesOf } from '../lib/documentForm';

/** The kind of the error a save with no line filled in puts on line 1. */
export const noLineMark = 'noLine';

/**
 * Takes that mark back once another line is filled in while line 1 stays blank: line 1 is then not
 * saved, so there is nothing on it to put right. `field` is the isian the mark stands on; none on a
 * form that marks no isian.
 */
export function useDropNoLineMark<Values extends FieldValues>(
  { subscribe, getFieldState, clearErrors }: UseFormReturn<Values>,
  field: string | undefined,
): void {
  const drop = useEffectEvent((values: Values) => {
    if (field === undefined) {
      return;
    }
    const name = firstLinePath<Values>(field);
    const [first, ...others] = linesOf(values);
    if (
      getFieldState(name).error?.type === noLineMark &&
      first !== undefined &&
      isBlankLine(first) &&
      !others.every(isBlankLine)
    ) {
      clearErrors(name);
    }
  });
  useEffect(
    () =>
      subscribe({
        formState: { values: true },
        callback: ({ values }) => {
          drop(values);
        },
      }),
    [subscribe],
  );
}
