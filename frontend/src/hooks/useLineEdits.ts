import { useCallback, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  type FieldValues,
  type Path,
  type PathValue,
  type UseFormReturn,
  useFieldArray,
} from 'react-hook-form';

import { fillValue, lineCopy, linesControl, rowsName, isBlankLine } from '../lib/documentForm';

/** What was done to the rows of a form, and what takes it back. */
type Change =
  | { kind: 'removed'; isMore: boolean; index: number; line: object }
  | { kind: 'copied' | 'inserted'; index: number }
  | { kind: 'moved'; from: number; to: number }
  | { kind: 'cleared'; lines: readonly object[] }
  | { kind: 'cell'; index: number; line: object };

/** `after` is what the form held once it was done: while it still does, Ctrl Z takes it back. */
type Edit = Change & { after: string };

interface Rows {
  /** How a line starts; none on a document without lines. */
  emptyLine: (() => object) | undefined;
  /** The form value of the second grid's rows; none on a form without one. */
  moreName: string | undefined;
}

/**
 * The lines of a document's form and the rows of its second grid, with what was done to them: a
 * line removed, copied, inserted or moved, and a cell filled from the one above it. Each is taken
 * back in turn, the last one first.
 */
export function useLineEdits<Values extends FieldValues>(
  form: UseFormReturn<Values>,
  { emptyLine, moreName }: Rows,
) {
  // A document without lines holds no `lines` value, so this stays empty and draws nothing. It is
  // switched off there: the empty list it would add counts as a change to the form.
  const lines = useFieldArray({
    control: linesControl(form.control),
    name: 'lines',
    disabled: emptyLine === undefined,
  });
  // Seen as `lines` is: append, insert and remove are all the module does with either.
  const moreRows = useFieldArray({
    control: linesControl(form.control),
    name: rowsName(moreName ?? 'more'),
    disabled: moreName === undefined,
  });
  const [edits, setEdits] = useState<readonly Edit[]>([]);
  // Whether something was typed since the last of them, also what its isian has not taken yet.
  const typed = useRef(false);
  const last = edits.at(-1);
  const { getValues } = form;

  const forget = useCallback(() => {
    setEdits([]);
  }, []);
  const note = useCallback(
    (change: Change) => {
      const after = JSON.stringify(getValues());
      typed.current = false;
      setEdits((all) => [...all, { ...change, after }]);
    },
    [getValues],
  );

  const { append, insert, move, remove, replace } = lines;
  const {
    append: appendMore,
    insert: insertMore,
    remove: removeMore,
    replace: replaceMore,
  } = moreRows;
  const removeRow = useCallback(
    (isMore: boolean, index: number) => {
      const line = lineCopy(getValues(), isMore ? (moreName ?? '') : 'lines', index);
      (isMore ? removeMore : remove)(index);
      note({ kind: 'removed', isMore, index, line });
    },
    [getValues, moreName, note, remove, removeMore],
  );
  const copyLine = useCallback(
    (index: number) => {
      insert(index + 1, lineCopy(getValues(), 'lines', index), { shouldFocus: false });
      note({ kind: 'copied', index: index + 1 });
    },
    [getValues, insert, note],
  );
  const insertLine = useCallback(
    (index: number) => {
      if (emptyLine !== undefined) {
        insert(index, emptyLine(), { shouldFocus: false });
        note({ kind: 'inserted', index });
      }
    },
    [emptyLine, insert, note],
  );
  const moveLine = useCallback(
    (from: number, to: number) => {
      move(from, to);
      note({ kind: 'moved', from, to });
    },
    [move, note],
  );
  /**
   * A line picked from a list, or a run of them, at its place among the lines. What was done before
   * is no longer offered back: putting a line back beside it could repeat one.
   */
  const pickLine = useCallback(
    (index: number, line: object | object[]) => {
      insert(index, line, { shouldFocus: false });
      forget();
    },
    [forget, insert],
  );
  /** Every line put anew, such as those a Tunai diterima reaches. */
  const replaceLines = useCallback(
    (all: readonly object[]) => {
      replace(all);
      forget();
    },
    [forget, replace],
  );
  /** Every line taken out at once, which is offered back as a whole. */
  const clearLines = useCallback(() => {
    const count = (getValues('lines' as Path<Values>) as readonly unknown[]).length;
    const all = Array.from({ length: count }, (_, index) => lineCopy(getValues(), 'lines', index));
    replaceLines([]);
    note({ kind: 'cleared', lines: all });
  }, [getValues, note, replaceLines]);
  /**
   * Takes out the lines, and the rows of the second grid, with nothing filled in, so those left are
   * numbered as they are saved.
   */
  const dropBlankLines = useCallback(() => {
    const rowsOf = (name: string) => {
      const count = (getValues(name as Path<Values>) as readonly unknown[]).length;
      const all = Array.from({ length: count }, (_, index) => lineCopy(getValues(), name, index));
      const kept = all.filter((line) => !isBlankLine(line));
      return kept.length < count ? kept : undefined;
    };
    const kept = rowsOf('lines');
    if (kept !== undefined) {
      replaceLines(kept);
    }
    const keptMore = moreName === undefined ? undefined : rowsOf(moreName);
    if (keptMore !== undefined) {
      replaceMore(keptMore);
      forget();
    }
  }, [forget, getValues, moreName, replaceLines, replaceMore]);
  /**
   * Hands `take` what the line above holds of the field `name`, as if the User had put it there;
   * nothing for a field that has no line above it.
   */
  const copyAbove = useCallback(
    (name: string, take: (value: string) => void) => {
      const [, rows = '', at = '', field = ''] = /^(\w+)\.(\d+)\.(\w+)$/.exec(name) ?? [];
      const index = Number(at);
      if (rows !== 'lines' || index === 0) {
        return;
      }
      const above: unknown = getValues(`lines.${String(index - 1)}.${field}` as Path<Values>);
      // The same choice taken anew would fill the rest of the line again.
      if (typeof above === 'string' && above !== getValues(name as Path<Values>)) {
        const line = lineCopy(getValues(), 'lines', index);
        flushSync(() => {
          take(above);
        });
        note({ kind: 'cell', index, line });
      }
    },
    [getValues, note],
  );

  /** Whether the form is as the last edit left it, so that Ctrl Z is about that edit. */
  const isUndoable = () => !typed.current && last?.after === JSON.stringify(getValues());
  const undo = () => {
    if (last === undefined) {
      return;
    }
    switch (last.kind) {
      case 'removed': {
        const rows = last.isMore ? moreRows : lines;
        const at = Math.min(last.index, rows.fields.length);
        (last.isMore ? insertMore : insert)(at, last.line, { shouldFocus: false });
        break;
      }
      case 'copied':
      case 'inserted':
        remove(last.index);
        break;
      case 'moved':
        move(last.to, last.from);
        break;
      case 'cleared':
        replace([...last.lines]);
        break;
      case 'cell':
        for (const [field, value] of Object.entries(last.line)) {
          fillValue(
            form,
            `lines.${String(last.index)}.${field}` as Path<Values>,
            value as PathValue<Values, Path<Values>>,
          );
        }
    }
    setEdits(edits.slice(0, -1));
  };

  return {
    lineIds: lines.fields.map(({ id }) => id),
    moreIds: moreRows.fields.map(({ id }) => id),
    last,
    append,
    appendMore,
    removeRow,
    copyLine,
    insertLine,
    moveLine,
    pickLine,
    replaceLines,
    clearLines,
    dropBlankLines,
    copyAbove,
    isUndoable,
    undo,
    /** The rows are no longer the ones that were edited, such as another Pelanggan's. */
    forget,
    /** Something was typed: from here on Ctrl Z is the isian's own. */
    noteTyping: () => {
      typed.current = true;
    },
  };
}
