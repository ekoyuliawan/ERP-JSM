import {
  type FieldErrors,
  type FieldValues,
  type Path,
  type UseFormSetFocus,
  get,
} from 'react-hook-form';

import { wordsAfterName } from './serverErrors';

/**
 * Focuses the first field of `fields`, the order on screen, that has an error; false when none
 * has one. A form whose inputs do not all mount in that order uses this with
 * `shouldFocusError: false`, since react-hook-form focuses in mount order: a choice whose
 * options load late, or a field another choice brings in, would come last.
 */
export function focusFirstError<Values extends FieldValues>(
  errors: FieldErrors<Values>,
  fields: readonly Path<Values>[],
  setFocus: UseFormSetFocus<Values>,
): boolean {
  const first = fields.find((name) => get(errors, name) !== undefined);
  if (first === undefined) {
    return false;
  }
  setFocus(first);
  return true;
}

/**
 * Why the rows `name` as a whole are refused, such as too many of them; no input shows it. The
 * lines of the document when `name` is left out.
 */
export function wholeLinesError(errors: object, name = 'lines'): string | undefined {
  const message: unknown = get(wholeLines(errors, name), 'message');
  return typeof message === 'string' ? message : undefined;
}

/** The same, as it follows "Semua baris". */
export function wholeLinesWords(errors: object, name = 'lines'): string | undefined {
  return wordsAfterName(wholeLines(errors, name));
}

function wholeLines(errors: object, name: string): unknown {
  return get(errors, `${name}.root.message`) === undefined
    ? get(errors, name)
    : get(errors, `${name}.root`);
}
