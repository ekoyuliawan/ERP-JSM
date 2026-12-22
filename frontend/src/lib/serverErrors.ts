import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';

import { ServerValidationError } from './api/errors';

/**
 * Puts each server field error on the form field it names, and focuses the first of them in
 * the order of `fields`, which is the order on screen. Errors on fields the form does not have
 * are left for SaveErrors to show above the form.
 */
export function placeServerErrors<Values extends FieldValues>(
  error: unknown,
  fields: readonly Path<Values>[],
  setError: UseFormSetError<Values>,
) {
  if (!(error instanceof ServerValidationError)) {
    return;
  }
  const messageByField = new Map(error.fields.map(({ field, message }) => [field, message]));
  let shouldFocus = true;
  for (const name of fields) {
    const message = messageByField.get(name);
    if (message !== undefined) {
      setError(name, { message }, { shouldFocus });
      shouldFocus = false;
    }
  }
}

/** The 1-based line a server error field such as "lines.2.amount" names, if it names one. */
export function lineOfField(field: string): number | undefined {
  const match = /^lines\.(\d+)\./.exec(field);
  return match?.[1] === undefined ? undefined : Number(match[1]) + 1;
}
