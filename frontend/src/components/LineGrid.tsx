import { TrashIcon } from '@phosphor-icons/react/dist/csr/Trash';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { Button, ConfigProvider } from 'antd';
import {
  type FocusEvent,
  type FunctionComponent,
  type KeyboardEvent,
  type ReactNode,
  memo,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import { flushSync } from 'react-dom';

import { useLineGridTheme } from '../hooks/useContentTheme';
import { InGrid } from '../lib/lineCells';
import { messages } from '../lib/messages';
import { Amount } from './Amount';
import styles from './LineGrid.module.css';
import { type LineActions, LineMenu } from './LineMenu';
import { ReadValue } from './ReadValue';
import { RequiredMark } from './RequiredMark';

const text = messages.documentForm;

const heldWidths = {
  figure: styles.figureColumn,
  deduction: styles.deductionColumn,
};

export interface LineColumn<Props> {
  key: string;
  title: string;
  required?: boolean;
  /** Numbers stand against the right edge. */
  align?: 'end';
  /** For what belongs to the column before it, such as the unit its item sells in. */
  muted?: boolean;
  /** For what a line only shows, such as its Jumlah: it stands on the colour of the heads. */
  reads?: boolean;
  /** The columns without one share what is left. */
  width?: string;
  /**
   * What the column holds, where the width of the window decides its own:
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
  /** What the menu of a line offers beside Hapus; the same object from one render to the next. */
  actions?: LineActions;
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
 * sight. Alt with ↑ or ↓ moves between lines in the same column, Alt Delete removes the line, and
 * Shift F10 opens its menu. A row is drawn again only for what its cells are given, so typing in one leaves the
 * others alone.
 */
export function LineGrid<Shared extends object>({
  columns,
  shared,
  ids,
  onRemove,
  actions,
  onEmptied,
  Note,
  label = text.linesTitle,
  removeLabel = text.removeLine,
}: LineGridProps<Shared>) {
  const body = useRef<HTMLTableSectionElement>(null);
  // The rows of the lines, not the notes under them.
  const lineRows = useCallback(
    () => [
      ...(body.current?.querySelectorAll<HTMLTableRowElement>(':scope > tr[data-line]') ?? []),
    ],
    [],
  );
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
  const focusCell = useCallback(
    (index: number, column: number) => {
      const cell = lineRows()[index]?.cells[column];
      // An output is a choice already made, such as the invoice of a line.
      cell?.querySelector<HTMLElement>('input, textarea, button, output[tabindex]')?.focus();
    },
    [lineRows],
  );
  // A new line takes the focus in its first isian; a moved one keeps it on its menu.
  const menuActions = useMemo<LineActions | undefined>(
    () =>
      actions && {
        copy:
          actions.copy &&
          ((index) => {
            flushSync(() => {
              actions.copy?.(index);
            });
            focusCell(index + 1, 1);
          }),
        insert: (index) => {
          flushSync(() => {
            actions.insert(index);
          });
          focusCell(index, 1);
        },
        move: (from, to) => {
          flushSync(() => {
            actions.move(from, to);
          });
          lineRows()[to]?.querySelector<HTMLElement>('[data-menu]')?.focus();
        },
      },
    [actions, focusCell, lineRows],
  );
  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const { target, key } = event;
    if (key === 'F10' && event.shiftKey && target instanceof Element) {
      const menu = target.closest('tr[data-line]')?.querySelector<HTMLElement>('[data-menu]');
      if (menu) {
        event.preventDefault();
        event.stopPropagation();
        menu.click();
      }
      return;
    }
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
      columns.map(({ key, align, muted, reads, Cell }) => (
        <td
          key={key}
          className={styles.cell}
          data-align={align}
          data-muted={muted}
          data-reads={reads}
        >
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
          onFocus={showWhole}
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
            <col className={actions === undefined ? styles.removeColumn : styles.menuColumn} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">{text.lineNumberLabel}</th>
              {columns.map(({ key, title, required, align, muted }) => (
                <th key={key} scope="col" data-align={align} data-muted={muted}>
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
                actions={menuActions}
                isLast={index === ids.length - 1}
              />
            ))}
          </tbody>
        </table>
      </InGrid>
    </ConfigProvider>
  );
}

/** Says a choice whole while the keyboard is on it, where its column cuts it short. */
function showWhole({ target }: FocusEvent<HTMLElement>): void {
  const cell = target.closest('td');
  const chosen = target.closest('.ant-select')?.querySelector('.ant-select-content');
  if (cell === null) {
    return;
  }
  if (chosen instanceof HTMLElement && chosen.scrollWidth > chosen.clientWidth) {
    cell.dataset.whole = chosen.textContent;
  } else {
    delete cell.dataset.whole;
  }
}

interface RowProps {
  index: number;
  cells: (index: number) => ReactNode;
  note: ((index: number) => ReactNode) | undefined;
  /** How many columns a note runs across. */
  noteSpan: number;
  onRemove: (index: number) => void;
  removeLabel: (no: number) => string;
  actions: LineActions | undefined;
  isLast: boolean;
}

const Row = memo(function Row({
  index,
  cells,
  note,
  noteSpan,
  onRemove,
  removeLabel,
  actions,
  isLast,
}: RowProps) {
  const no = index + 1;
  const row = (
    <tr data-line={index}>
      <td className={styles.number}>
        <span>{no}</span>
        {/* In the place of the number while a cell of the line is wrong, which its isian says. */}
        <WarningCircleIcon aria-hidden weight="fill" className={styles.wrong} />
      </td>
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
        {actions !== undefined && (
          <LineMenu index={index} isLast={isLast} actions={actions} onRemove={onRemove} />
        )}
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
