import { TrashIcon } from '@phosphor-icons/react/dist/csr/Trash';
import { Button, ConfigProvider } from 'antd';
import { type ComponentType, type ReactNode, memo, useCallback } from 'react';

import { messages } from '../lib/messages';
import { lineGridTheme } from '../theme';
import { InGrid } from './DocumentFormFields';
import styles from './LineGrid.module.css';
import { RequiredMark } from './RequiredMark';

const text = messages.documentForm;

/** One column of a document's lines. */
export interface LineColumn<Props> {
  key: string;
  title: string;
  required?: boolean;
  /** Numbers stand against the right edge. */
  align?: 'end';
  /** A share of the grid; the column without one takes what is left. */
  width?: string;
  Cell: ComponentType<Props>;
}

interface LineGridProps<Shared> {
  columns: readonly LineColumn<Shared & { index: number }>[];
  /** What every cell is given beside its line's index; the same object until it changes. */
  shared: Shared;
  /** The id of each line, in the order of the lines. */
  ids: readonly string[];
  onRemove: (index: number) => void;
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
}: LineGridProps<Shared>) {
  const cells = useCallback(
    (index: number) =>
      columns.map(({ key, align, Cell }) => (
        <td key={key} className={styles.cell} data-align={align}>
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
            {columns.map(({ key, width }) => (
              <col key={key} style={width === undefined ? {} : { width }} />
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
          <tbody>
            {ids.map((id, index) => (
              <Row key={id} index={index} cells={cells} onRemove={onRemove} />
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
          onClick={() => {
            onRemove(index);
          }}
        />
      </td>
    </tr>
  );
});
