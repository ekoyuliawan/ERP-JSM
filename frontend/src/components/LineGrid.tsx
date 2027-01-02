import { TrashIcon } from '@phosphor-icons/react/dist/csr/Trash';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { Button, ConfigProvider } from 'antd';
import {
  type FocusEvent,
  type FunctionComponent,
  type KeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
  memo,
  useCallback,
  useId,
  useMemo,
  useRef,
} from 'react';
import { flushSync } from 'react-dom';

import { useLineGridTheme } from '../hooks/useContentTheme';
import { rowKey } from '../lib/gridKeys';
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
  /**
   * Note is shown in a place of its own under the lines, for one line at a time: the one last in
   * use. The place is the nearest positioned box around the grid, its foot.
   */
  lane?: boolean;
  /** A second set of rows under the lines, in the same columns, under a heading of their own. */
  more?: MoreGridRows<Shared> | undefined;
  /** Enter past the last isian of the lines adds a line, though the form goes on under them. */
  ownEnd?: boolean;
}

export interface MoreGridRows<Shared> {
  title: string;
  /** Each stands in the column of the same key; the others stay empty. */
  columns: readonly LineColumn<Shared & { index: number }>[];
  ids: readonly string[];
  onRemove: (index: number) => void;
  onEmptied: () => void;
  removeLabel: (no: number) => string;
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
  lane = false,
  more,
  ownEnd,
  label = text.linesTitle,
  removeLabel = text.removeLine,
}: LineGridProps<Shared>) {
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
  const moreColumns = more?.columns;
  const moreCells = useCallback(
    (index: number) =>
      columns.map((column) => {
        const own = moreColumns?.find(({ key }) => key === column.key);
        if (own === undefined) {
          return <td key={column.key} className={styles.dead} />;
        }
        const { key, align, Cell } = own;
        return (
          <td key={key} className={styles.cell} data-align={align}>
            <Cell {...shared} index={index} />
          </td>
        );
      }),
    [columns, moreColumns, shared],
  );
  const note = useCallback(
    (index: number) => (Note === undefined ? null : <Note {...shared} index={index} />),
    [Note, shared],
  );
  const headingId = useId();
  // Its name across the columns it calls as the lines do, then the names of those it does not.
  const heading = ({ title, columns: own }: MoreGridRows<Shared>) => {
    const named = columns.map((column) => {
      const mine = own.find(({ key }) => key === column.key);
      return mine === undefined || mine.title === column.title ? undefined : mine;
    });
    const first = named.findIndex((column) => column !== undefined);
    const span = first === -1 ? columns.length + 1 : first;
    return (
      <>
        <td />
        <th id={headingId} scope="colgroup" colSpan={span}>
          {title}
        </th>
        {first !== -1 &&
          columns.slice(first).map((column, at) => {
            const mine = named[first + at];
            return mine === undefined ? (
              <td key={column.key} />
            ) : (
              <th key={column.key} scope="col" data-align={mine.align}>
                {mine.title}
                {mine.required === true && <RequiredMark />}
              </th>
            );
          })}
        {first !== -1 && <td />}
      </>
    );
  };
  return (
    <ConfigProvider theme={useLineGridTheme()} variant="borderless">
      <InGrid value>
        <table
          className={styles.grid}
          aria-label={label}
          onFocus={showWhole}
          onInput={forgetWhole}
          // Ctrl D and the like fill an isian with no input of its own.
          onKeyDownCapture={forgetWhole}
          // Its cells draw their own box around a wrong isian (InvalidFocus.module.css).
          data-marks-invalid
          data-lane={lane ? true : undefined}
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
          <Rows
            ids={ids}
            cells={cells}
            note={Note === undefined ? undefined : note}
            noteSpan={columns.length + 1}
            removeLabel={removeLabel}
            onRemove={onRemove}
            onEmptied={onEmptied}
            actions={actions}
            lane={lane}
            ownEnd={ownEnd}
          />
          {more !== undefined && more.ids.length > 0 && (
            <Rows
              ids={more.ids}
              cells={moreCells}
              note={undefined}
              noteSpan={columns.length + 1}
              removeLabel={more.removeLabel}
              onRemove={more.onRemove}
              onEmptied={more.onEmptied}
              actions={undefined}
              heading={{ id: headingId, cells: heading(more) }}
            />
          )}
        </table>
      </InGrid>
    </ConfigProvider>
  );
}

interface RowsProps {
  ids: readonly string[];
  cells: (index: number) => ReactNode;
  note: ((index: number) => ReactNode) | undefined;
  noteSpan: number;
  removeLabel: (no: number) => string;
  onRemove: (index: number) => void;
  onEmptied: () => void;
  actions: LineActions | undefined;
  lane?: boolean;
  ownEnd?: boolean | undefined;
  /** For the rows of a second set: the cells of the row above them, and the id that names them. */
  heading?: { id: string; cells: ReactNode };
}

/** One set of rows of the grid, with the keys that move between them and remove them. */
function Rows({
  ids,
  cells,
  note,
  noteSpan,
  removeLabel,
  onRemove,
  onEmptied,
  actions,
  lane = false,
  ownEnd,
  heading,
}: RowsProps) {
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
  const onKeyDown = (event: KeyboardEvent<HTMLTableSectionElement>) => {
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
    const asked = rowKey(event);
    if (asked === null) {
      return;
    }
    const { row, column, step } = asked;
    const index = Number(row.dataset.line ?? row.dataset.note);
    if (step !== 0) {
      focusCell(index + step, column);
      return;
    }
    flushSync(() => {
      onRemove(index);
    });
    const left = lineRows().length;
    if (left === 0) {
      onEmptied();
    } else {
      focusCell(Math.min(index, left - 1), column);
    }
  };
  // The line whose isian, or whose note's, took the focus is the one the lane shows.
  const onFocus = (event: FocusEvent<HTMLTableSectionElement>) => {
    const row = event.target.closest('tr');
    const isNote = row?.dataset.note !== undefined;
    const line = isNote ? row.previousElementSibling : row;
    if (!(line instanceof HTMLTableRowElement) || line.dataset.line === undefined) {
      return;
    }
    for (const each of lineRows()) {
      delete each.dataset.active;
    }
    line.dataset.active = '';
    if (isNote) {
      line.scrollIntoView({ block: 'nearest' });
    }
  };
  return (
    <tbody
      ref={body}
      onKeyDownCapture={onKeyDown}
      {...(lane && { onFocus })}
      {...(heading !== undefined && { 'aria-labelledby': heading.id })}
      data-own-end={ownEnd === true ? true : undefined}
      data-more-rows={heading === undefined ? undefined : true}
    >
      {heading !== undefined && <tr className={styles.heading}>{heading.cells}</tr>}
      {ids.map((id, index) => (
        <Row
          key={id}
          index={index}
          cells={cells}
          note={note}
          removeLabel={removeLabel}
          noteSpan={noteSpan}
          lane={lane}
          onRemove={remove}
          actions={menuActions}
          isLast={index === ids.length - 1}
        />
      ))}
    </tbody>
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
  } else if (isCutNumber(target)) {
    cell.dataset.whole = target.value;
  } else {
    delete cell.dataset.whole;
  }
}

function isCutNumber(target: Element): target is HTMLInputElement {
  return (
    target instanceof HTMLInputElement &&
    target.inputMode === 'decimal' &&
    target.scrollWidth > target.clientWidth
  );
}

/** What was said whole is what the isian held; typed in, it is no longer. */
function forgetWhole({ target }: SyntheticEvent): void {
  if (target instanceof HTMLInputElement && target.inputMode === 'decimal') {
    delete target.closest('td')?.dataset.whole;
  }
}

interface RowProps {
  index: number;
  cells: (index: number) => ReactNode;
  note: ((index: number) => ReactNode) | undefined;
  /** How many columns a note runs across. */
  noteSpan: number;
  lane: boolean;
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
  lane,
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
          {lane ? (
            <div className={styles.lane} data-lane-box>
              {note(index)}
            </div>
          ) : (
            note(index)
          )}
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
