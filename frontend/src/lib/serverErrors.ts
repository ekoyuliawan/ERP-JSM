import { type FieldValues, type Path, type UseFormSetError, get } from 'react-hook-form';

import { ServerValidationError } from './api/errors';
import { isBlankLine } from './documentForm';

/**
 * The server writes its reasons to stand after a field's name, in lower case: one said alone
 * begins a sentence of its own. Only on screen; after a name it stays as written.
 */
export const asSentence = (said: string) => said.charAt(0).toUpperCase() + said.slice(1);

/** Where a field's error keeps the server's own wording, beside the sentence its isian shows. */
const asWritten = 'server';

/** The words of a field's error as they follow its name, as in "Kepala form: tanggal ...". */
export function wordsAfterName(error: unknown): string | undefined {
  const written: unknown = get(error, `types.${asWritten}`) ?? get(error, 'message');
  return typeof written === 'string' ? written : undefined;
}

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
      setError(
        name,
        { message: asSentence(message), types: { [asWritten]: message } },
        { shouldFocus },
      );
      shouldFocus = false;
    }
  }
}

/**
 * A refusal of a request made without the blank lines of `typed`, renumbered to the lines of a
 * form that still holds them: the server's line 0 is the first that is filled in.
 */
export function amongBlankLines(error: unknown, typed: FieldValues): unknown {
  if (!(error instanceof ServerValidationError)) {
    return error;
  }
  return new ServerValidationError(
    error.fields.map((refused) => {
      const [, name = '', sent = '', rest = ''] = /^(\w+)\.(\d+)(\..+)$/.exec(refused.field) ?? [];
      const rows: unknown = typed[name];
      if (!Array.isArray(rows)) {
        return refused;
      }
      const filled = rows.flatMap((row: unknown, index) =>
        typeof row === 'object' && row !== null && isBlankLine(row) ? [] : [index],
      );
      const at = filled[Number(sent)];
      return at === undefined ? refused : { ...refused, field: `${name}.${String(at)}${rest}` };
    }),
  );
}

/** The 1-based line a server error field such as "lines.2.amount" names, if it names one. */
export function lineOfField(field: string): number | undefined {
  const match = /^lines\.(\d+)\./.exec(field);
  return match?.[1] === undefined ? undefined : Number(match[1]) + 1;
}
