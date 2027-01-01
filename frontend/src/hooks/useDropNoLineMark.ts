import { useEffect, useEffectEvent } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';

import { isBlankLine, lineFieldPath, linesOf } from '../lib/documentForm';

/** The kind of the error a save with too few lines filled in puts on a blank one. */
export const noLineMark = 'noLine';

/**
 * Takes that mark back once `least` other lines are filled in while the marked one stays blank: it
 * is then not saved, so there is nothing on it to put right. `field` is the isian the mark stands
 * on; none on a form that marks no isian.
 */
export function useDropNoLineMark<Values extends FieldValues>(
  { subscribe, getFieldState, clearErrors }: UseFormReturn<Values>,
  field: string | undefined,
  least: number,
): void {
  const drop = useEffectEvent((values: Values) => {
    if (field === undefined) {
      return;
    }
    const lines = linesOf(values);
    if (lines.filter((line) => !isBlankLine(line)).length < least) {
      return;
    }
    lines.forEach((line, index) => {
      const name = lineFieldPath<Values>(index, field);
      if (isBlankLine(line) && getFieldState(name).error?.type === noLineMark) {
        clearErrors(name);
      }
    });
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
