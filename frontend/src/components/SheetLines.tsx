import { ConfigProvider, Table, type TableProps, Typography } from 'antd';

import { useScrollRegion } from '../hooks/useScrollRegion';
import { useStickyOffset } from '../hooks/useStickyHead';
import { lineRow } from '../lib/lineChecks';
import { formatAmount } from '../lib/money';
import { messages } from '../lib/messages';
import { sheetLinesTheme } from '../theme';
import { Amount } from './Amount';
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
  account: { code: string; name: string };
  note: string | undefined;
}) {
  return (
    <LineName>
      <Typography.Text strong>
        {messages.documentForm.refLabel(account.code, account.name)}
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
    dpp_amount: string;
    ppn_amount: string;
  };
  text: { noTax: string; dppLabel: string; ppnLabel: string };
  minorUnit: number;
  children?: React.ReactNode;
}) {
  const money = (amount: string) => <Amount shown={formatAmount(amount, minorUnit)} />;
  return (
    <>
      <LineCode>{line.tax_code === undefined ? text.noTax : line.tax_code.code}</LineCode>
      {line.tax_code !== undefined && <LineNote>{line.tax_code.name}</LineNote>}
      <LineNote figure>
        <span>{text.dppLabel}</span> <span>{money(line.dpp_amount)}</span>
      </LineNote>
      <LineNote figure>
        <span>{text.ppnLabel}</span> <span>{money(line.ppn_amount)}</span>
      </LineNote>
      {children}
    </>
  );
}

/** A line's Pusat Biaya, its code over its name; nothing while it has none. */
export function LineCostCenter({
  costCenter,
}: {
  costCenter: { code: string; name: string } | undefined;
}) {
  return (
    costCenter !== undefined && (
      <>
        <LineCode>{costCenter.code}</LineCode>
        <LineNote>{costCenter.name}</LineNote>
      </>
    )
  );
}

/** What a cell says under its main value, small. A `figure` is never broken over two lines. */
export function LineNote({ figure, children }: { figure?: boolean; children: React.ReactNode }) {
  return <div className={figure === true ? styles.figureNote : styles.note}>{children}</div>;
}

/** Under the lines: what the document says in words at the start, its totals at the end. */
export function SheetFoot({ children }: { children: React.ReactNode }) {
  return <div className={styles.foot}>{children}</div>;
}

interface SheetLinesProps<Row> extends Pick<
  TableProps<Row>,
  'rowKey' | 'columns' | 'dataSource' | 'locale'
> {
  /** Names, to the keyboard, the box the table scrolls sideways in. */
  label?: string;
  /** False for a second table of a sheet, whose rows are not the lines its checks lead to. */
  anchored?: boolean;
}

/**
 * A document's lines on its sheet: ruled above and below their column heads, which stay under the
 * page's head however many lines there are. Columns that do not fit scroll, also by keyboard.
 */
export function SheetLines<Row extends object>({
  rowKey,
  columns,
  dataSource,
  locale,
  label = messages.documentForm.linesTitle,
  anchored = true,
}: SheetLinesProps<Row>) {
  const offsetHeader = useStickyOffset();
  const scrollRegion = useScrollRegion(label);
  return (
    <ConfigProvider theme={sheetLinesTheme}>
      <div ref={scrollRegion}>
        <Table<Row>
          // AntD takes each of these only when it has one.
          {...(rowKey !== undefined && { rowKey })}
          {...(columns !== undefined && { columns })}
          {...(dataSource !== undefined && { dataSource })}
          {...(locale !== undefined && { locale })}
          size="small"
          pagination={false}
          // Its rows are in the order of the line numbers.
          {...(anchored && { onRow: (_, index) => lineRow((index ?? 0) + 1) })}
          scroll={{ x: true }}
          sticky={{ offsetHeader }}
          className={styles.lines ?? ''}
          classNames={{
            header: { cell: styles.headCell ?? '' },
            body: { cell: styles.cell ?? '' },
          }}
        />
      </div>
    </ConfigProvider>
  );
}
