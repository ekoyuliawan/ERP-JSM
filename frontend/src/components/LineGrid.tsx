import { TrashIcon } from '@phosphor-icons/react/dist/csr/Trash';
import { Button, ConfigProvider } from 'antd';
import {
  type FunctionComponent,
  type KeyboardEvent,
  type ReactNode,
  memo,
  useCallback,
  useRef,
} from 'react';
import { flushSync } from 'react-dom';

import { messages } from '../lib/messages';
import { useLineGridTheme } from '../hooks/useContentTheme';
import { Amount } from './Amount';
import { InGrid } from './DocumentFormFields';
import styles from './LineGrid.module.css';
import { ReadValue } from './ReadValue';
import { RequiredMark } from './RequiredMark';

const text = messages.documentForm;

const heldWidths = {
  name: styles.nameColumn,
  figure: styles.figureColumn,
  deduction: styles.deductionColumn,
};

export interface LineColumn<Props> {
  key: string;
  title: string;
  required?: boolean;
  /** Numbers stand against the right edge. */
  align?: 'end';
  /** For what a line only shows, such as the unit its item sells in. */
  muted?: boolean;
  /** The columns without one share what is left. */
  width?: string;
  /**
   * What the column holds, where the width of the window decides its own:
   * - name: what names the line, from 1200px wide enough for a name, the rest going to the other
   *   column without a width; below that the two share alike.
   * - figure: amounts, narrower below 1200px, on a grid with many of them.
   * - deduction: a deduction from such an amount, narrower still, and wider from 1200 and 1440px.
   */
  holds?: keyof typeof heldWidths;
  /** A function, so a column made for fewer props than a document gives still fits. */
  Cell: FunctionComponent<Props>;
}

interface LineGridProps<Shared> {
  columns: readonly LineColumn<Shared & { index: number }>[];
  /** What every cell is given beside its line's index; the same object until it changes. */
  shared: Shared;
  /** The id of each line, in the order of the lines. */
  ids: readonly string[];
  onRemove: (index: number) => void;
  /** Called once the last line is removed, to put the focus somewhere. */
  onEmptied: () => void;
  /** Names the table to a screen reader; the lines of the document when left out. */
  label?: string;
  /** Names a line's Hapus button by its number; "Hapus baris 1" when left out. */
  removeLabel?: (no: number) => string;
  /** What is said under a line, across its columns; a line with nothing to say gets no room. */
  Note?: FunctionComponent<Shared & { index: number }> | undefined;
}

/**
 * The lines of a document, one row of the table for one line, under column names that stay in
 * sight. Alt with ↑ or ↓ moves between lines in the same column, and Alt Delete removes the
 * line. A row is drawn again only for what its cells are given, so typing in one leaves the
 * others alone.
 */
export function LineGrid<Shared extends object>({
  columns,
  shared,
  ids,
  onRemove,
  onEmptied,
  Note,
  label = text.linesTitle,
  removeLabel = text.removeLine,
}: LineGridProps<Shared>) {
  const body = useRef<HTMLTableSectionElement>(null);
  // The rows of the lines, not the notes under them.
  const lineRows = () => [
    ...(body.current?.querySelectorAll<HTMLTableRowElement>(':scope > tr[data-line]') ?? []),
  ];
  // The button pressed goes with its line: the focus moves to that of the line in its place.
  const remove = useCallback(
    (index: number) => {
      flushSync(() => {
        onRemove(index);
      });
      const left = [...(body.current?.querySelectorAll<HTMLElement>('[data-remove]') ?? [])];
      const next = left[index] ?? left.at(-1);
      if (next === undefined) {
        onEmptied();
      } else {
        next.focus();
      }
    },
    [onRemove, onEmptied],
  );
  // The isian of one column, or its Hapus button, of the line at `index`.
  const focusCell = (index: number, column: number) => {
    const cell = lineRows()[index]?.cells[column];
    // An output is a choice already made, such as the invoice of a line.
    cell?.querySelector<HTMLElement>('input, textarea, button, output[tabindex]')?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const { target, key } = event;
    if (!event.altKey || event.ctrlKey || event.metaKey || !(target instanceof Element)) {
      return;
    }
    // None for a key from a dropdown, which sits outside the table.
    const cell = target.closest('td');
    const row = cell?.parentElement;
    const step = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
    if (
      !(row instanceof HTMLTableRowElement) ||
      // The note under a line belongs to it, and so do the isian in that note.
      (row.dataset.line ?? row.dataset.note) === undefined ||
      cell === null ||
      (step === 0 && key !== 'Delete')
    ) {
      return;
    }
    // Ahead of the isian, which would open its list or delete a character.
    event.preventDefault();
    event.stopPropagation();
    const index = Number(row.dataset.line ?? row.dataset.note);
    if (step !== 0) {
      focusCell(index + step, cell.cellIndex);
      return;
    }
    flushSync(() => {
      onRemove(index);
    });
    const left = lineRows().length;
    if (left === 0) {
      onEmptied();
    } else {
      focusCell(Math.min(index, left - 1), cell.cellIndex);
    }
  };
  const cells = useCallback(
    (index: number) =>
      columns.map(({ key, align, muted, Cell }) => (
        <td key={key} className={styles.cell} data-align={align} data-muted={muted}>
          <Cell {...shared} index={index} />
        </td>
      )),
    [columns, shared],
  );
  const note = useCallback(
    (index: number) => (Note === undefined ? null : <Note {...shared} index={index} />),
    [Note, shared],
  );
  return (
    <ConfigProvider theme={useLineGridTheme()} variant="borderless">
      <InGrid value>
        <table
          className={styles.grid}
          aria-label={label}
          onKeyDownCapture={onKeyDown}
          // Its cells draw their own box around a wrong isian (InvalidFocus.module.css).
          data-marks-invalid
        >
          <colgroup>
            <col className={styles.numberColumn} />
            {columns.map(({ key, width, holds }) => (
              <col
                key={key}
                className={holds === undefined ? undefined : heldWidths[holds]}
                style={width === undefined ? {} : { width }}
              />
            ))}
            <col className={styles.removeColumn} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">{text.lineNumberLabel}</th>
              {columns.map(({ key, title, required, align }) => (
                <th key={key} scope="col" data-align={align}>
                  {title}
                  {required === true && <RequiredMark />}
                </th>
              ))}
              <td />
            </tr>
          </thead>
          <tbody ref={body}>
            {ids.map((id, index) => (
              <Row
                key={id}
                index={index}
                cells={cells}
                note={Note === undefined ? undefined : note}
                removeLabel={removeLabel}
                noteSpan={columns.length + 1}
                onRemove={remove}
              />
            ))}
          </tbody>
        </table>
      </InGrid>
    </ConfigProvider>
  );
}

interface RowProps {
  index: number;
  cells: (index: number) => ReactNode;
  note: ((index: number) => ReactNode) | undefined;
  /** How many columns a note runs across. */
  noteSpan: number;
  onRemove: (index: number) => void;
  removeLabel: (no: number) => string;
}

const Row = memo(function Row({ index, cells, note, noteSpan, onRemove, removeLabel }: RowProps) {
  const no = index + 1;
  const row = (
    <tr data-line={index}>
      <td className={styles.number}>{no}</td>
      {cells(index)}
      <td className={styles.remove}>
        <Button
          type="text"
          icon={<TrashIcon aria-hidden />}
          aria-label={removeLabel(no)}
          aria-keyshortcuts="Alt+Delete"
          // Tab goes from one isian to the next; the keyboard removes a line with Alt Delete.
          tabIndex={-1}
          data-remove
          onClick={() => {
            onRemove(index);
          }}
        />
      </td>
    </tr>
  );
  return note === undefined ? (
    row
  ) : (
    <>
      {row}
      {/* Not a row to a screen reader, or table navigation stops on an empty one after every
          line. Whether or not it speaks: the region has to stay where it is. */}
      <tr className={styles.note} role="none" data-note={index}>
        <td role="none" />
        <td role="none" colSpan={noteSpan}>
          {note(index)}
        </td>
      </tr>
    </>
  );
});

/** An amount a line only shows. */
export function LineFigure({ label, shown }: { label: string; shown: string }) {
  return (
    <ReadValue aria-label={label} title={shown}>
      <Amount shown={shown} />
    </ReadValue>
  );
}
