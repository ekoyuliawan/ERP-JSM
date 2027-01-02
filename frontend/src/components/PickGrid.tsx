import { Checkbox, ConfigProvider } from 'antd';
import {
  type FunctionComponent,
  type KeyboardEvent,
  type ReactNode,
  memo,
  useCallback,
  useContext,
  useId,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';

import { useLineGridTheme } from '../hooks/useContentTheme';
import { rowKey } from '../lib/gridKeys';
import { InGrid, Unpicked } from '../lib/lineCells';
import { messages } from '../lib/messages';
import lineStyles from './LineGrid.module.css';
import styles from './PickGrid.module.css';

const text = messages.documentForm;

/** The characters of 9.999.999.999.999,00: what a column of amounts holds at its usual width. */
const usualFigure = 20;

/** Those of 9.999.999.999,00: what a column of deductions holds, narrower below 1440px. */
const usualDeduction = 16;

/**
 * The width of a column of amounts: wider only where what the list adds up to is longer than the
 * usual column, so that a sum at its foot is never cut. It goes by the list and not by what is
 * typed, so no column moves while the User works.
 */
function amountWidth(largest: string): string {
  return largest.length > usualFigure
    ? `calc(${String(largest.length)}ch + var(--ant-grid-cell-padding) + var(--ant-page-padding))`
    : 'var(--ant-amount-column-width)';
}

/**
 * The width of each kind of column. Below 1440px a deduction's is narrower than an amount's; where
 * the list adds up to more than that holds it is as wide as the amounts, so none typed is cut.
 */
function columnWidths(largest: string): Record<Holds, string> {
  const amount = amountWidth(largest);
  return {
    name: 'var(--ant-pick-name-column-width)',
    date: 'var(--ant-due-date-column-width)',
    amount,
    deduction: largest.length > usualDeduction ? amount : 'var(--ant-pick-deduction-column-width)',
  };
}

/** Amounts and deductions stand at the end of their cells. */
function alignOf(holds: Holds): 'end' | undefined {
  return holds === 'amount' || holds === 'deduction' ? 'end' : undefined;
}

/** As wide as its columns need: less than that, it is scrolled sideways. */
function leastWidth(
  columns: readonly { holds: Holds; roomy?: boolean }[],
  widths: Record<Holds, string>,
): string {
  const each = columns.map(({ holds, roomy }) =>
    roomy === true ? `(${widths[holds]} + 2 * var(--ant-margin-xl))` : widths[holds],
  );
  return `calc(var(--ant-line-number-width) + ${each.join(' + ')})`;
}

type Holds = 'name' | 'date' | 'amount' | 'deduction';

/** What the grid needs of a row, whatever else it holds. */
export interface GridRow {
  key: string;
  line: number | undefined;
  /** What the row is about, the same object until the list it comes from is loaded again. */
  candidate: object | undefined;
}

export interface PickColumn<Shared, Row> {
  key: string;
  title: string;
  /**
   * What the column holds: the document the row is about, which stays in sight when the others are
   * scrolled sideways, a date, an amount, or a deduction from an amount, which is smaller.
   */
  holds: Holds;
  /** For a document column with something beside the number: it is never narrower than both need. */
  roomy?: boolean;
  /** For what a row only shows: it stands on the colour of the heads. */
  reads?: boolean;
  Cell: FunctionComponent<Shared & { row: Row; no: number }>;
  /** What stands under the column, such as its sum. */
  Foot?: FunctionComponent<Shared>;
}

interface PickGridProps<Shared, Row extends GridRow> {
  columns: readonly PickColumn<Shared, Row>[];
  /** What every cell is given beside its row; the same object until it changes. */
  shared: Shared;
  /** Every row, in the order on screen; the same objects until a row is picked or unpicked. */
  rows: readonly Row[];
  /** The largest figure a column of amounts can come to, as written, such as what the list sums to. */
  largest: string;
  /** What the saved lines add up to, as written: more than the list where its rows are gone. */
  saved?: string;
  /** Whether a row not picked is shown, such as one the search finds. Picked rows always are. */
  isFound: (row: Row) => boolean;
  /** Whether a row can be picked at all. */
  canPick: (row: Row) => boolean;
  /** Names a row's checkbox. */
  pickLabel: (row: Row) => string;
  /** Names the checkbox of the column head, which picks and unpicks every row. */
  allLabel: string;
  onPick: (row: Row) => void;
  onPickAll: () => void;
  onUnpick: (row: Row, line: number) => void;
  onUnpickAll: () => void;
  /** What is said under a picked row, across its columns. */
  note?: ((row: Row, line: number) => ReactNode) | undefined;
  /** What stands where there is no row, such as why. */
  empty: ReactNode;
}

/**
 * Whether a row can stay as drawn: a row is made anew whenever the lines are, and drawing every
 * row again for one checkbox is slow on a long list.
 */
function isSameRow<Row extends GridRow>(before: RowProps<Row>, after: RowProps<Row>): boolean {
  return (
    before.row.key === after.row.key &&
    before.row.line === after.row.line &&
    before.row.candidate === after.row.candidate &&
    before.no === after.no &&
    before.cells === after.cells &&
    before.note === after.note &&
    before.canPick === after.canPick &&
    before.wrong === after.wrong &&
    before.label === after.label &&
    before.onToggle === after.onToggle
  );
}

/**
 * Every candidate of a document with a checkbox, such as each open invoice of a Pelanggan: the
 * lines saved are the rows checked. Alt with ↑ or ↓ moves between rows in the same column, and Alt
 * Delete unchecks the row.
 */
export function PickGrid<Shared extends object, Row extends GridRow>({
  columns,
  shared,
  rows,
  largest,
  saved = '',
  isFound,
  canPick,
  pickLabel,
  allLabel,
  onPick,
  onPickAll,
  onUnpick,
  onUnpickAll,
  note,
  empty,
}: PickGridProps<Shared, Row>) {
  // Made once for this grid's kind of row, which a memo of the module could not name.
  const [RowView] = useState(() => memo(PickRowView<Row>, isSameRow<Row>));
  const body = useRef<HTMLTableSectionElement>(null);
  const unpicked = useContext(Unpicked);
  const widths = columnWidths(saved.length > largest.length ? saved : largest);
  const pickable = rows.filter(canPick);
  const picked = rows.filter((row) => row.line !== undefined);
  const isAll = pickable.length > 0 && pickable.every((row) => row.line !== undefined);
  const cells = useCallback(
    (row: Row, no: number) =>
      columns.map(({ key, holds, reads, Cell }) => (
        <td
          key={key}
          className={`${lineStyles.cell ?? ''} ${styles[holds] ?? ''}`}
          data-align={alignOf(holds)}
          data-reads={reads}
        >
          <Cell {...shared} row={row} no={no} />
        </td>
      )),
    [columns, shared],
  );
  const shown = rows.flatMap((row, at) =>
    row.line !== undefined || isFound(row) ? [{ row, no: at + 1 }] : [],
  );
  const toggle = useCallback(
    (row: Row) => {
      if (row.line === undefined) {
        onPick(row);
      } else {
        onUnpick(row, row.line);
      }
    },
    [onPick, onUnpick],
  );
  const onKeyDown = (event: KeyboardEvent<HTMLTableSectionElement>) => {
    const asked = rowKey(event);
    if (asked === null) {
      return;
    }
    const { row, column, step } = asked;
    const lineRows = () => [
      ...(body.current?.querySelectorAll<HTMLTableRowElement>(':scope > tr[data-line]') ?? []),
    ];
    const key_ = row.dataset.key ?? row.dataset.note;
    const at = lineRows().findIndex((each) => each.dataset.key === key_);
    // Onto the row at `index`, or the next one on in that direction with something to focus in the
    // column: a row that cannot be checked has only disabled isian.
    const focusCell = (index: number, onward: 1 | -1) => {
      const all = lineRows();
      for (let each = index; each >= 0 && each < all.length; each += onward) {
        const isian = all[each]?.cells[column]?.querySelector<HTMLElement>(
          'input:not(:disabled), textarea:not(:disabled), output[tabindex]',
        );
        if (isian) {
          isian.focus();
          return;
        }
      }
    };
    if (step !== 0) {
      focusCell(at + step, step);
      return;
    }
    const own = rows.find((candidate) => candidate.key === key_);
    if (own?.line !== undefined) {
      const { line } = own;
      flushSync(() => {
        onUnpick(own, line);
      });
      // Its isian were drawn anew; a row that left the screen with its line passes the focus on.
      focusCell(Math.min(at, lineRows().length - 1), 1);
    }
  };
  return (
    <ConfigProvider theme={useLineGridTheme()} variant="borderless">
      <InGrid value>
        <table
          className={`${lineStyles.grid ?? ''} ${styles.grid ?? ''}`}
          aria-label={text.linesTitle}
          data-marks-invalid
          style={{ minWidth: leastWidth(columns, widths) }}
        >
          <colgroup>
            <col className={styles.checkColumn} />
            {columns.map(({ key, holds }) => (
              <col
                key={key}
                className={styles[`${holds}Column`]}
                style={alignOf(holds) === 'end' ? { width: widths[holds] } : undefined}
              />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className={styles.check}>
                <Checkbox
                  aria-label={allLabel}
                  checked={isAll}
                  indeterminate={!isAll && picked.length > 0}
                  disabled={pickable.length === 0}
                  onChange={isAll ? onUnpickAll : onPickAll}
                />
              </th>
              {columns.map(({ key, title, holds }) => (
                <th key={key} scope="col" className={styles[holds]} data-align={alignOf(holds)}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={body} onKeyDownCapture={onKeyDown}>
            {shown.map(({ row, no }) => (
              <RowView
                key={row.key}
                row={row}
                no={no}
                cells={cells}
                note={note}
                noteSpan={columns.length}
                canPick={canPick(row)}
                // The first row that can be picked is the first isian of the list.
                wrong={row === pickable[0] ? unpicked : undefined}
                label={pickLabel(row)}
                onToggle={toggle}
              />
            ))}
            {shown.length === 0 && (
              <tr className={styles.empty}>
                {/* A tab stop: with no row there is nothing else to reach the table by, to scroll it
                    sideways from the keyboard. */}
                <td colSpan={columns.length + 1} tabIndex={0}>
                  {rows.length === 0 ? empty : text.noneFound}
                </td>
              </tr>
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td className={styles.check} />
                {columns.map(({ key, holds, Foot }) => (
                  <td key={key} className={styles[holds]} data-align={alignOf(holds)}>
                    {Foot !== undefined && <Foot {...shared} />}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </InGrid>
    </ConfigProvider>
  );
}

interface RowProps<Row extends GridRow> {
  row: Row;
  no: number;
  cells: (row: Row, no: number) => ReactNode;
  note: ((row: Row, line: number) => ReactNode) | undefined;
  noteSpan: number;
  canPick: boolean;
  label: string;
  /** What is wrong with the row's checkbox, if anything. */
  wrong: string | undefined;
  onToggle: (row: Row) => void;
}

function PickRowView<Row extends GridRow>({
  row,
  no,
  cells,
  note,
  noteSpan,
  canPick,
  label,
  wrong,
  onToggle,
}: RowProps<Row>) {
  const picked = row.line !== undefined;
  const wrongId = useId();
  return (
    <>
      <tr data-line={no - 1} data-key={row.key} data-picked={picked ? true : undefined}>
        <td className={styles.check}>
          <Checkbox
            aria-label={label}
            checked={picked}
            disabled={!picked && !canPick}
            aria-keyshortcuts={picked ? 'Alt+Delete' : undefined}
            aria-invalid={wrong !== undefined}
            aria-describedby={wrong === undefined ? undefined : wrongId}
            onChange={() => {
              onToggle(row);
            }}
          />
          {wrong !== undefined && (
            <span id={wrongId} className={styles.said}>
              {wrong}
            </span>
          )}
        </td>
        {cells(row, no)}
      </tr>
      {/* Not a row to a screen reader. Also while it says nothing, so what it comes to say is read
          out. */}
      {note !== undefined && (
        <tr className={lineStyles.note} role="none" data-note={row.key}>
          <td role="none" />
          <td role="none" colSpan={noteSpan}>
            <div className={styles.note}>{row.line === undefined ? null : note(row, row.line)}</div>
          </td>
        </tr>
      )}
    </>
  );
}
