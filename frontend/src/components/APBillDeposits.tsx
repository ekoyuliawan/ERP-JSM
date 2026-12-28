import { useFieldArray, useWatch } from 'react-hook-form';

import { useOpenDeposits } from '../hooks/useAPBills';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { type APBillValues, depositAmountPath } from '../lib/apBillForm';
import { chosenShare, depositRefusal } from '../lib/apBillDeposits';
import type { APBill, APBillFormOptions } from '../lib/api/client';
import { depositRows } from '../lib/depositDeduction';
import { messages } from '../lib/messages';
import { DepositDeductions } from './DepositDeductions';
import type { DocumentPartProps } from './DocumentFormPage';
import { LoadFailed } from './LoadFailed';

const text = messages.apBills;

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
  const [vendorId, postingDate, chosen, lines] = useWatch({
    control: form.control,
    name: ['vendor_id', 'posting_date', 'deposits', 'lines'],
  });
  const query = useOpenDeposits(vendorId);
  const failure = useLoadFailure(query);
  const { append, remove } = useFieldArray({ control: form.control, name: 'deposits' });
  const offered = query.data;

  if (vendorId === '') {
    return null;
  }
  if (failure !== null && offered === undefined) {
    return <LoadFailed message={text.depositsFailed} retry={[query]} />;
  }
  const rows = depositRows(
    offered ?? [],
    chosen.map(({ vendor_deposit_id }) => vendor_deposit_id),
    (id) => saved?.deposits.find(({ vendor_deposit_id }) => vendor_deposit_id === id)?.number,
  ).map(({ open, ...row }) => {
    const taken = chosen[row.chosen];
    return {
      ...row,
      open:
        open === undefined
          ? undefined
          : { description: open.description, date: open.posting_date, remaining: open.remaining },
      refusal: open === undefined ? text.depositGone : depositRefusal(open, postingDate),
      share: taken && chosenShare(taken, offered, saved, currency),
    };
  });
  if (offered === undefined || rows.length === 0) {
    return null;
  }

  return (
    <DepositDeductions
      text={text}
      rows={rows}
      currency={currency}
      control={form.control}
      idPrefix={idPrefix}
      amountPath={depositAmountPath}
      lines={lines}
      chosen={chosen}
      onDeduct={(id, amount) => {
        append({ vendor_deposit_id: id, amount }, { shouldFocus: false });
      }}
      onRemove={remove}
    />
  );
}
