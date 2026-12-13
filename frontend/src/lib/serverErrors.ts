import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';

import { ServerValidationError } from './api/errors';

/**
 * Puts each server field error on the form field it names. Errors on fields the form does
 * not have are left for SaveErrors to show above the form.
 */
export function placeServerErrors<Values extends FieldValues>(
  error: unknown,
  fields: readonly Path<Values>[],
  setError: UseFormSetError<Values>,
) {
  if (!(error instanceof ServerValidationError)) {
    return;
  }
  for (const { field, message } of error.fields) {
    const name = fields.find((candidate) => candidate === field);
    if (name !== undefined) {
      setError(name, { message });
    }
  }
}

/** The 1-based line a server error field such as "lines.2.amount" names, if it names one. */
export function lineOfField(field: string): number | undefined {
  const match = /^lines\.(\d+)\./.exec(field);
  return match?.[1] === undefined ? undefined : Number(match[1]) + 1;
}
