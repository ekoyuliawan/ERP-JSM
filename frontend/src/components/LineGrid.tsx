import { TrashIcon } from '@phosphor-icons/react/dist/csr/Trash';
import { Button, ConfigProvider } from 'antd';
import { type ComponentType, type ReactNode, memo, useCallback, useRef } from 'react';
import { flushSync } from 'react-dom';

import { messages } from '../lib/messages';
import { lineGridTheme } from '../theme';
import { InGrid } from './DocumentFormFields';
import styles from './LineGrid.module.css';
import { RequiredMark } from './RequiredMark';

const text = messages.documentForm;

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
   * The column that names the line: from 1200px wide enough for a name, the rest going to the
   * other column without a width; below that the two share alike.
   */
  holdsName?: boolean;
  Cell: ComponentType<Props>;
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
}

/**
 * The lines of a document, one row of the table for one line, under column names that stay in
 * sight. A row is drawn again only for what its cells are given, so typing in one leaves the
 * others alone.
 */
export function LineGrid<Shared extends object>({
  columns,
  shared,
  ids,
  onRemove,
  onEmptied,
}: LineGridProps<Shared>) {
  const body = useRef<HTMLTableSectionElement>(null);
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
  const cells = useCallback(
    (index: number) =>
      columns.map(({ key, align, muted, Cell }) => (
        <td key={key} className={styles.cell} data-align={align} data-muted={muted}>
          <Cell {...shared} index={index} />
        </td>
      )),
    [columns, shared],
  );
  return (
    <ConfigProvider theme={lineGridTheme} variant="borderless">
      <InGrid value>
        <table className={styles.grid} aria-label={text.linesTitle}>
          <colgroup>
            <col className={styles.numberColumn} />
            {columns.map(({ key, width, holdsName }) => (
              <col
                key={key}
                className={holdsName === true ? styles.nameColumn : undefined}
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
              <Row key={id} index={index} cells={cells} onRemove={remove} />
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
  onRemove: (index: number) => void;
}

const Row = memo(function Row({ index, cells, onRemove }: RowProps) {
  const no = index + 1;
  return (
    <tr>
      <td className={styles.number}>{no}</td>
      {cells(index)}
      <td className={styles.remove}>
        <Button
          type="text"
          icon={<TrashIcon aria-hidden />}
          aria-label={text.removeLine(no)}
          data-remove
          onClick={() => {
            onRemove(index);
          }}
        />
      </td>
    </tr>
  );
});
