import { Button, ConfigProvider, Table, type TableProps, Tooltip, Typography } from 'antd';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { useScrollRegion } from '../hooks/useScrollRegion';
import { useStickyTable } from '../hooks/usePrinting';
import { useStickyOffset } from '../hooks/useStickyHead';
import { lineRow } from '../lib/lineChecks';
import { formatAmount } from '../lib/money';
import { messages } from '../lib/messages';
import { sheetLinesTheme } from '../theme';
import { Amount } from './Amount';
import { CutText } from './CutText';
import styles from './SheetLines.module.css';

/** What a line is for. It keeps its room, however many figures stand beside it. */
export function LineName({ children }: { children: React.ReactNode }) {
  return <div className={styles.name}>{children}</div>;
}

/** A line's Account, with what the line says about itself under it. */
export function LineAccount({
  account,
  note,
}: {
  /** Absent on a line of a Draf saved incomplete. */
  account: { code: string; name: string } | undefined;
  note: string | undefined;
}) {
  return (
    <LineName>
      <Typography.Text strong>
        {account === undefined ? '–' : messages.documentForm.refLabel(account.code, account.name)}
      </Typography.Text>
      {note !== undefined && <div>{note}</div>}
    </LineName>
  );
}

/** A cell's code, kept whole. */
export function LineCode({ children }: { children: React.ReactNode }) {
  return <div className={styles.code}>{children}</div>;
}

/**
 * A line's Kode Pajak, with the DPP and PPN it gives; `children` adds what else the document
 * works out from it.
 */
export function LineTax({
  line,
  text,
  minorUnit,
  children,
}: {
  line: {
    tax_code?: { code: string; name: string } | undefined;
    dpp_amount?: string | undefined;
    ppn_amount?: string | undefined;
  };
  text: { noTax: string; dppLabel: string; ppnLabel: string };
  minorUnit: number;
  children?: React.ReactNode;
}) {
  const money = (amount: string) => <Amount shown={formatAmount(amount, minorUnit)} />;
  return (
    <>
      {line.tax_code === undefined ? (
        <LineCode>{text.noTax}</LineCode>
      ) : (
        <TaxCode {...line.tax_code} />
      )}
      {line.dpp_amount !== undefined && (
        <LineNote figure>
          <span>{text.dppLabel}</span> <span>{money(line.dpp_amount)}</span>
        </LineNote>
      )}
      {line.ppn_amount !== undefined && (
        <LineNote figure>
          <span>{text.ppnLabel}</span> <span>{money(line.ppn_amount)}</span>
        </LineNote>
      )}
      {children}
    </>
  );
}

function TaxCode({ code, name }: { code: string; name: string }) {
  return (
    <LineCode>
      <NamedCode code={code} whole={name} />
    </LineCode>
  );
}

/**
 * A code that says its name to whom points at it or rests the keyboard on it. The name is read out
 * with it, and printed: paper has no pointer. A code too long for its column ends in an ellipsis.
 */
function NamedCode({ code, whole, name = whole }: { code: string; whole: string; name?: string }) {
  return (
    <>
      <Tooltip title={whole} trigger={['hover', 'focus']} placement="bottomLeft" arrow={false}>
        <span tabIndex={0} data-own-words className={styles.namedCode}>
          {code}
        </span>
      </Tooltip>
      <span className={`${styles.note ?? ''} ${styles.codeName ?? ''}`}>{name}</span>
    </>
  );
}

/**
 * A line's Pusat Biaya, as its code; empty while it has none. `roomy` where the table has few
 * figures, so the name has room beside the code, in one line.
 */
export function LineCostCenter({
  costCenter,
  roomy = false,
}: {
  costCenter: { code: string; name: string } | undefined;
  roomy?: boolean;
}) {
  const className = `${styles.centre ?? ''} ${roomy ? (styles.roomy ?? '') : ''}`;
  if (costCenter === undefined) {
    return <div className={className} />;
  }
  const whole = messages.documentForm.refLabel(costCenter.code, costCenter.name);
  return (
    <div className={className}>
      {roomy ? (
        <CutText whole={whole} focusable />
      ) : (
        <NamedCode code={costCenter.code} whole={whole} name={costCenter.name} />
      )}
    </div>
  );
}

/** What a cell says under its main value, small. A `figure` is never broken over two lines. */
export function LineNote({ figure, children }: { figure?: boolean; children: React.ReactNode }) {
  return <div className={figure === true ? styles.figureNote : styles.note}>{children}</div>;
}

/** Under the lines: what the document says in words and its other facts, then its totals. */
export function SheetFoot({
  notes,
  details,
  children,
}: {
  notes?: React.ReactNode;
  details?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.foot}>
      <div className={styles.about}>
        {notes}
        {details}
      </div>
      <div className={styles.totals}>{children}</div>
    </div>
  );
}

/**
 * `columns` with the Pusat Biaya's title kept on one line. In the title itself, as AntD sizes the
 * columns by drawing their titles.
 */
function keptTitles<Row>(columns: NonNullable<TableProps<Row>['columns']>) {
  return columns.map((column) =>
    column.key === 'cost-center' && typeof column.title === 'string'
      ? { ...column, title: <span className={styles.centreTitle}>{column.title}</span> }
      : column,
  );
}

/** The most lines a sheet shows before the User asks for all of them (spec #518). */
const sheetRows = 12;

interface SheetLinesProps<Row> extends Pick<
  TableProps<Row>,
  'rowKey' | 'columns' | 'dataSource' | 'locale' | 'summary' | 'tableLayout'
> {
  /** Names, to the keyboard, the box the table scrolls sideways in. */
  label?: string;
  /** False for a second table of a sheet, whose rows are not the lines its checks lead to. */
  anchored?: boolean;
  /** False for a table that always shows every row, such as the deposits deducted. */
  collapsible?: boolean;
  /** How wide the table is at the least; a box narrower than that scrolls. */
  minWidth?: number;
}

/**
 * A document's lines on its sheet: ruled above and below their column heads, which stay under the
 * page's head however many lines there are. Columns that do not fit scroll, also by keyboard. A
 * document of more than `sheetRows` lines shows the first of them until asked for all; a print has
 * every one.
 */
export function SheetLines<Row extends object>({
  rowKey,
  columns,
  dataSource,
  locale,
  summary,
  tableLayout,
  label = messages.documentForm.linesTitle,
  anchored = true,
  collapsible = true,
  minWidth,
}: SheetLinesProps<Row>) {
  const offsetHeader = useStickyOffset();
  const stickyTable = useStickyTable(minWidth ?? true, { offsetHeader });
  const scrollRegion = useScrollRegion(label);
  const [all, setAll] = useState(false);
  const around = useRef<HTMLDivElement>(null);
  const count = dataSource?.length ?? 0;
  const collapsed = collapsible && !all && count > sheetRows;
  const showAll = () => {
    // Drawn at once: the focus goes to the first line shown, in place of the button that leaves.
    flushSync(() => {
      setAll(true);
    });
    const rows = around.current?.querySelectorAll<HTMLElement>('tbody > tr[data-row-key]');
    Array.from(rows ?? [])
      .at(sheetRows)
      ?.focus({ preventScroll: true });
  };
  return (
    <ConfigProvider theme={sheetLinesTheme}>
      <div ref={around} data-sheet-lines="">
        <div ref={scrollRegion}>
          <Table<Row>
            // AntD takes each of these only when it has one.
            {...(rowKey !== undefined && { rowKey })}
            {...(columns !== undefined && { columns: keptTitles(columns) })}
            {...(dataSource !== undefined && { dataSource })}
            {...(locale !== undefined && { locale })}
            {...(summary !== undefined && { summary })}
            {...(tableLayout !== undefined && { tableLayout })}
            size="small"
            pagination={false}
            onRow={(_, index) => ({
              // Its rows are in the order of the line numbers.
              ...(anchored ? lineRow((index ?? 0) + 1) : { tabIndex: -1 }),
              ...(collapsed && (index ?? 0) >= sheetRows && { hidden: true }),
            })}
            scroll={stickyTable.scroll}
            sticky={stickyTable.sticky}
            className={styles.lines ?? ''}
            classNames={{
              header: { cell: styles.headCell ?? '' },
              body: { cell: styles.cell ?? '' },
            }}
          />
        </div>
        {collapsed && (
          <div className={styles.more}>
            <Button type="link" data-show-all="" onClick={showAll}>
              {messages.documentForm.showAllLines(count)}
            </Button>
          </div>
        )}
      </div>
    </ConfigProvider>
  );
}
