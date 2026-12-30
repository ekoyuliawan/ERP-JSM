import { useFieldArray, useWatch } from 'react-hook-form';

import { useLoadFailure } from '../hooks/useLoadFailure';
import { useOpenCustomerDeposits } from '../hooks/useSalesInvoices';
import type { SalesInvoice, SalesInvoiceFormOptions } from '../lib/api/client';
import { depositRows } from '../lib/depositDeduction';
import { messages } from '../lib/messages';
import { chosenCustomerShare, customerDepositRefusal } from '../lib/salesInvoiceDeposits';
import {
  depositAmountPath,
  depositCollected,
  type SalesInvoiceValues,
} from '../lib/salesInvoiceForm';
import { collectedDiffers } from '../lib/vatCollector';
import { DepositDeductions } from './DepositDeductions';
import type { DocumentPartProps } from './DocumentFormPage';
import { LoadFailed } from './LoadFailed';

const text = messages.salesInvoices;

/**
 * The Uang Muka Pelanggan of the chosen Pelanggan, under the lines of the form: which the invoice
 * deducts, by how much, and the PPN that goes with it. Nothing while the Pelanggan has none. One
 * deducted whose PPN is not paid as `collected` says of the invoice's is marked.
 */
export function SalesInvoiceDeposits({
  form,
  saved,
  currency,
  idPrefix,
  collected,
}: DocumentPartProps<SalesInvoice, SalesInvoiceFormOptions, SalesInvoiceValues> & {
  collected: boolean | undefined;
}) {
  const [customerId, invoiceDate, chosen, lines] = useWatch({
    control: form.control,
    name: ['customer_id', 'invoice_date', 'deposits', 'lines'],
  });
  const query = useOpenCustomerDeposits(customerId);
  const failure = useLoadFailure(query);
  const { append, remove } = useFieldArray({ control: form.control, name: 'deposits' });
  const offered = query.data;

  if (customerId === '') {
    return null;
  }
  if (failure !== null && offered === undefined) {
    return <LoadFailed message={text.depositsFailed} retry={[query]} />;
  }
  const rows = depositRows(
    offered ?? [],
    chosen.map(({ customer_deposit_id }) => customer_deposit_id),
    (id) => saved?.deposits.find(({ customer_deposit_id }) => customer_deposit_id === id)?.number,
  ).map(({ open, ...row }) => {
    const taken = chosen[row.chosen];
    return {
      ...row,
      open:
        open === undefined
          ? undefined
          : { description: open.description, date: open.invoice_date, remaining: open.remaining },
      refusal:
        open === undefined
          ? text.depositGone
          : (customerDepositRefusal(open, invoiceDate) ?? differing(taken, collected)),
      share: taken && chosenCustomerShare(taken, offered, saved, currency),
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
        const open = offered.find((deposit) => deposit.id === id);
        append(
          {
            customer_deposit_id: id,
            amount,
            ppn_collected_by_customer: open === undefined ? null : depositCollected(open),
          },
          { shouldFocus: false },
        );
      }}
      onRemove={remove}
    />
  );
}

/** What is said of a deducted deposit whose PPN is paid by the other one than the invoice's. */
function differing(
  chosen: { ppn_collected_by_customer: boolean | null } | undefined,
  collected: boolean | undefined,
) {
  if (chosen === undefined || collected === undefined || !collectedDiffers(chosen, collected)) {
    return undefined;
  }
  // The deposit's is the other one, whichever the invoice's is.
  return text.depositCollectedBy(!collected);
}
