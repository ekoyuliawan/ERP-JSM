import { PiggyBankIcon } from '@phosphor-icons/react/dist/csr/PiggyBank';
import { Button } from 'antd';
import { flushSync } from 'react-dom';
import { useFieldArray, useWatch } from 'react-hook-form';

import { useOpenDeposits } from '../hooks/useAPBills';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { type APBillValues, depositAmountPath } from '../lib/apBillForm';
import { chosenShare, depositRefusal } from '../lib/apBillDeposits';
import type { APBill, APBillFormOptions } from '../lib/api/client';
import { depositRows } from '../lib/depositDeduction';
import { messages } from '../lib/messages';
import { formatAmount, sumAmounts } from '../lib/money';
import { DepositDeductions } from './DepositDeductions';
import type { DocumentPartProps } from './DocumentFormPage';
import { LoadFailed } from './LoadFailed';

const text = messages.apBills;

type PartProps = DocumentPartProps<APBill, APBillFormOptions, APBillValues>;

/**
 * The button beside Tambah baris that opens the Uang Muka of the chosen Vendor, saying how much can
 * be deducted. Nothing while the Vendor has none.
 */
export function APBillDepositsToggle({
  form,
  currency,
  isOpen,
  onToggle,
}: PartProps & { isOpen: boolean; onToggle: () => void }) {
  const [vendorId, postingDate, chosen] = useWatch({
    control: form.control,
    name: ['vendor_id', 'posting_date', 'deposits'],
  });
  const offered = useOpenDeposits(vendorId).data;
  if (vendorId === '' || offered === undefined || (offered.length === 0 && chosen.length === 0)) {
    return null;
  }
  const available = sumAmounts(
    offered
      .filter((deposit) => depositRefusal(deposit, postingDate) === undefined)
      .map(({ remaining }) => remaining),
  );
  const open = isOpen || chosen.length > 0;
  return (
    <Button
      type="link"
      icon={<PiggyBankIcon aria-hidden />}
      aria-expanded={open}
      onClick={(event) => {
        const formElement = event.currentTarget.closest('form');
        // Open with a deposit deducted, it stays open: the button only leads to it.
        const closes = isOpen && chosen.length === 0;
        if (chosen.length === 0) {
          flushSync(onToggle);
        }
        // What opens takes the focus, as a line added does.
        if (!closes) {
          formElement?.querySelector<HTMLElement>('[data-section] input:not(:disabled)')?.focus();
        }
      }}
    >
      {text.openDeposits(formatAmount(available, currency.minor_unit))}
    </Button>
  );
}

/**
 * The Uang Muka Vendor of the chosen Vendor, under the lines of the form: which the bill deducts,
 * by how much, and the PPN and PPh 23 that go with it. Closed until asked for, or while the bill
 * deducts one; nothing while the Vendor has none.
 */
export function APBillDeposits({
  form,
  saved,
  currency,
  idPrefix,
  isOpen,
  onOpen,
}: PartProps & { isOpen: boolean; onOpen: () => void }) {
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
  if (offered === undefined || rows.length === 0 || (!isOpen && chosen.length === 0)) {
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
      onRemove={(index) => {
        // The last one unticked must not take the section, and the focus in it, away.
        onOpen();
        remove(index);
      }}
    />
  );
}
