import { Alert, Checkbox, type TableColumnsType, theme } from 'antd';
import { useMemo } from 'react';
import { useFieldArray, useWatch } from 'react-hook-form';

import { useOpenDeposits } from '../hooks/useAPBills';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { type APBillValues, depositAmountPath } from '../lib/apBillForm';
import { depositRefusal, depositShare } from '../lib/apBillDeposits';
import type { APBill, APBillFormOptions, OpenVendorDeposit } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { previewLine } from '../lib/lineTax';
import { messages } from '../lib/messages';
import {
  compareAmounts,
  formatAmount,
  parseAmount,
  subtractAmounts,
  sumAmounts,
} from '../lib/money';
import { Amount } from './Amount';
import { NumberInput } from './DocumentFormFields';
import type { DocumentPartProps } from './DocumentFormPage';
import { LoadFailed } from './LoadFailed';
import { RowsTitle } from './RowsTitle';
import { LineNote, SheetLines } from './SheetLines';

const text = messages.apBills;

/** A Uang Muka Vendor the form offers or already deducts. */
interface DepositRow {
  id: string;
  number: string;
  /** Its place among the deposits deducted, -1 while it is not. */
  chosen: number;
  /** What is left of it; none for one the saved bill deducts that is no longer offered. */
  open: OpenVendorDeposit | undefined;
}

/**
 * The Uang Muka Vendor of the chosen Vendor, under the lines of the form: which the bill deducts,
 * by how much, and the PPN and PPh 23 that go with it. Nothing while the Vendor has none.
 */
export function APBillDeposits({
  form,
  saved,
  currency,
  idPrefix,
}: DocumentPartProps<APBill, APBillFormOptions, APBillValues>) {
  const { token } = theme.useToken();
  const [vendorId, postingDate, chosen, lines] = useWatch({
    control: form.control,
    name: ['vendor_id', 'posting_date', 'deposits', 'lines'],
  });
  const query = useOpenDeposits(vendorId);
  const failure = useLoadFailure(query);
  const { append, remove } = useFieldArray({ control: form.control, name: 'deposits' });
  const offered = query.data;
  const rows = useMemo(() => depositRows(offered ?? [], chosen, saved), [offered, chosen, saved]);

  if (vendorId === '') {
    return null;
  }
  if (failure !== null && offered === undefined) {
    return <LoadFailed message={text.depositsFailed} retry={[query]} />;
  }
  if (offered === undefined || rows.length === 0) {
    return null;
  }

  const money = (amount: string) => <Amount shown={formatAmount(amount, currency.minor_unit)} />;
  const refusalOf = (row: DepositRow) =>
    row.open === undefined ? text.depositGone : depositRefusal(row.open, postingDate);
  const undeducted = chosen.length === 0 && rows.some((row) => refusalOf(row) === undefined);
  // What is left of it, or less when the lines still to be covered are worth less.
  const proposed = (deposit: OpenVendorDeposit) => {
    const worth = sumAmounts(
      lines.map(
        (line) => previewLine(line.quantity, line.unit_price, null, currency)?.amount ?? '0',
      ),
    );
    const left = subtractAmounts(
      worth,
      sumAmounts(chosen.map(({ amount }) => parseAmount(amount) ?? '0')),
    );
    const amount =
      compareAmounts(left, '0') > 0 && compareAmounts(left, deposit.remaining) < 0
        ? left
        : deposit.remaining;
    return formatAmount(amount, currency.minor_unit);
  };
  const shares = (row: DepositRow) =>
    row.open === undefined || row.chosen < 0
      ? undefined
      : depositShare(row.open, parseAmount(chosen[row.chosen]?.amount ?? '') ?? '0', currency);

  const columns: TableColumnsType<DepositRow> = [
    {
      title: text.deductColumnLabel,
      key: 'deduct',
      render: (_, row) => (
        <Checkbox
          aria-label={text.deductDeposit(row.number)}
          checked={row.chosen >= 0}
          disabled={row.chosen < 0 && refusalOf(row) !== undefined}
          onChange={(event) => {
            if (!event.target.checked) {
              remove(row.chosen);
            } else if (row.open !== undefined) {
              append(
                { vendor_deposit_id: row.id, amount: proposed(row.open) },
                { shouldFocus: false },
              );
            }
          }}
        />
      ),
    },
    {
      title: text.depositNumberLabel,
      key: 'number',
      render: (_, row) => {
        const refusal = refusalOf(row);
        return (
          <>
            {row.number}
            {row.open !== undefined && <LineNote>{row.open.description}</LineNote>}
            {refusal !== undefined && <LineNote>{refusal}</LineNote>}
          </>
        );
      },
    },
    {
      title: text.depositDateLabel,
      key: 'date',
      render: (_, { open }) => open !== undefined && formatDate(open.posting_date),
    },
    {
      title: text.depositRemainingLabel,
      key: 'remaining',
      align: 'right',
      render: (_, { open }) => open !== undefined && money(open.remaining),
    },
    {
      title: text.depositAmountLabel,
      key: 'amount',
      align: 'right',
      width: 'var(--ant-amount-column-width)',
      render: (_, row) =>
        row.chosen >= 0 && (
          <NumberInput
            control={form.control}
            idPrefix={idPrefix}
            name={depositAmountPath(row.chosen)}
            label={text.depositAmountOf(row.number)}
            required
            width="100%"
            format={(amount) => formatAmount(amount, currency.minor_unit)}
          />
        ),
    },
    {
      title: text.depositPpnLabel,
      key: 'ppn',
      align: 'right',
      render: (_, row) => {
        const share = shares(row);
        return share !== undefined && money(share.ppn);
      },
    },
    {
      title: text.depositPph23Label,
      key: 'pph23',
      align: 'right',
      render: (_, row) => {
        const share = shares(row);
        return share !== undefined && money(share.pph23);
      },
    },
  ];

  return (
    <div role="group" aria-label={text.depositsTitle}>
      <RowsTitle>{text.depositsTitle}</RowsTitle>
      {undeducted && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginSM }}
          title={text.depositsUndeducted}
        />
      )}
      <SheetLines<DepositRow>
        rowKey="id"
        anchored={false}
        label={text.depositsTitle}
        columns={columns}
        dataSource={rows}
      />
    </div>
  );
}

/** The deposits offered, with the ones deducted that no longer are, named as they were saved. */
function depositRows(
  offered: readonly OpenVendorDeposit[],
  chosen: APBillValues['deposits'],
  saved: APBill | undefined,
): DepositRow[] {
  const place = (id: string) => chosen.findIndex((deposit) => deposit.vendor_deposit_id === id);
  const gone = chosen
    .filter(({ vendor_deposit_id: id }) => offered.every((deposit) => deposit.id !== id))
    .map(({ vendor_deposit_id: id }) => ({
      id,
      number:
        saved?.deposits.find(({ vendor_deposit_id }) => vendor_deposit_id === id)?.number ?? id,
      chosen: place(id),
      open: undefined,
    }));
  return [
    ...offered.map((open) => ({ id: open.id, number: open.number, chosen: place(open.id), open })),
    ...gone,
  ];
}
