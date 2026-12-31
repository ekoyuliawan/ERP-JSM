import { Alert, Checkbox, ConfigProvider, type TableColumnsType, Typography, theme } from 'antd';
import type { Control, FieldValues, Path } from 'react-hook-form';

import { useLineGridTheme } from '../hooks/useContentTheme';
import type { Currency } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { proposedDeduction } from '../lib/depositDeduction';
import { formatAmount } from '../lib/money';
import { Amount } from './Amount';
import { CutText } from './CutText';
import styles from './DepositDeductions.module.css';
import { NumberInput } from './DocumentFormFields';
import lineStyles from './LineGrid.module.css';
import { RowsTitle } from './RowsTitle';
import { LineNote, SheetLines } from './SheetLines';

/** A Uang Muka a form offers or already deducts. */
export interface DeductionRow {
  id: string;
  number: string;
  /** Its place among the deposits deducted, -1 while it is not. */
  chosen: number;
  /** What is left of it; none for one the saved document deducts that is no longer offered. */
  open: { description: string; date: string; remaining: string } | undefined;
  /** Why it cannot be deducted, if it cannot. */
  refusal: string | undefined;
  /** What deducting it takes with it, while it is deducted. */
  share: { ppn: string; pph23: string } | undefined;
}

export interface DeductionText {
  depositsTitle: string;
  depositsUndeducted: string;
  deductColumnLabel: string;
  deductDeposit: (number: string) => string;
  depositNumberLabel: string;
  depositDateLabel: string;
  depositRemainingLabel: string;
  depositAmountLabel: string;
  depositAmountOf: (number: string) => string;
  depositPpnLabel: string;
  /** None on a document whose totals say what the deposits already withheld some other way. */
  depositPph23Label?: string;
}

interface DepositDeductionsProps<Values extends FieldValues> {
  text: DeductionText;
  rows: DeductionRow[];
  currency: Currency;
  control: Control<Values>;
  idPrefix: string;
  /** The form value of how much the deduction in `place` takes. */
  amountPath: (place: number) => Path<Values>;
  /** The lines and the deductions typed so far, from which the next one is proposed. */
  lines: readonly { quantity: string; unit_price: string }[];
  chosen: readonly { amount: string }[];
  onDeduct: (id: string, amount: string) => void;
  onRemove: (place: number) => void;
}

/**
 * The Uang Muka of the chosen party, under the lines of a form: which the document deducts, by how
 * much, and the taxes that go with it.
 */
export function DepositDeductions<Values extends FieldValues>({
  text,
  rows,
  currency,
  control,
  idPrefix,
  amountPath,
  lines,
  chosen,
  onDeduct,
  onRemove,
}: DepositDeductionsProps<Values>) {
  const { token } = theme.useToken();
  const cellTheme = useLineGridTheme();
  const money = (amount: string) => <Amount shown={formatAmount(amount, currency.minor_unit)} />;
  const undeducted =
    rows.every((row) => row.chosen < 0) && rows.some((row) => row.refusal === undefined);
  const pph23Label = text.depositPph23Label;

  const columns: TableColumnsType<DeductionRow> = [
    {
      title: text.deductColumnLabel,
      key: 'deduct',
      render: (_, row) => (
        <Checkbox
          aria-label={text.deductDeposit(row.number)}
          checked={row.chosen >= 0}
          disabled={row.chosen < 0 && row.refusal !== undefined}
          onChange={(event) => {
            if (!event.target.checked) {
              onRemove(row.chosen);
            } else if (row.open !== undefined) {
              const { target } = event.nativeEvent;
              const checked = target instanceof Element ? target.closest('tr') : null;
              onDeduct(row.id, proposedDeduction(row.open.remaining, lines, chosen, currency));
              // Deducted, the bar says more and is higher. The row is brought out from under it
              // once that is drawn: the focus it has asks for no scroll again.
              requestAnimationFrame(() => {
                checked?.scrollIntoView({ block: 'nearest' });
              });
            }
          }}
        />
      ),
    },
    {
      title: text.depositNumberLabel,
      key: 'number',
      render: (_, row) => (
        <>
          {row.open === undefined ? (
            row.number
          ) : (
            // One line, as a row of the grid above is.
            <div className={styles.name}>
              <CutText whole={`${row.number} ${row.open.description}`}>
                {row.number}{' '}
                <Typography.Text type="secondary">{row.open.description}</Typography.Text>
              </CutText>
            </div>
          )}
          {row.refusal !== undefined && (
            <div className={styles.refusal}>
              <LineNote>{row.refusal}</LineNote>
            </div>
          )}
        </>
      ),
    },
    {
      title: text.depositDateLabel,
      key: 'date',
      className: styles.reads ?? '',
      render: (_, { open }) => open !== undefined && formatDate(open.date),
    },
    {
      title: text.depositRemainingLabel,
      key: 'remaining',
      align: 'right',
      className: styles.reads ?? '',
      render: (_, { open }) => open !== undefined && money(open.remaining),
    },
    {
      title: text.depositAmountLabel,
      key: 'amount',
      align: 'right',
      width: 'var(--ant-amount-column-width)',
      // A cell of the grid above: the isian fills it and has no box of its own.
      className: lineStyles.cell ?? '',
      render: (_, row) =>
        row.chosen >= 0 && (
          <ConfigProvider theme={cellTheme} variant="borderless">
            <NumberInput
              control={control}
              idPrefix={idPrefix}
              name={amountPath(row.chosen)}
              label={text.depositAmountOf(row.number)}
              required
              width="100%"
              format={(amount) => formatAmount(amount, currency.minor_unit)}
            />
          </ConfigProvider>
        ),
    },
    {
      title: text.depositPpnLabel,
      key: 'ppn',
      align: 'right',
      className: styles.reads ?? '',
      render: (_, { share }) => share !== undefined && money(share.ppn),
    },
    ...(pph23Label === undefined
      ? []
      : [
          {
            title: pph23Label,
            key: 'pph23',
            align: 'right' as const,
            className: styles.reads ?? '',
            render: (_: unknown, { share }: DeductionRow) =>
              share !== undefined && money(share.pph23),
          },
        ]),
  ];

  return (
    // Its amounts draw their own frame, as the cells of the grid above do.
    <div
      role="group"
      aria-label={text.depositsTitle}
      className={styles.deposits}
      data-marks-invalid
    >
      <RowsTitle>{text.depositsTitle}</RowsTitle>
      {undeducted && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginSM }}
          title={text.depositsUndeducted}
        />
      )}
      <SheetLines<DeductionRow>
        rowKey="id"
        anchored={false}
        // A form: every row holds an input, and its error.
        collapsible={false}
        label={text.depositsTitle}
        columns={columns}
        dataSource={rows}
      />
    </div>
  );
}
