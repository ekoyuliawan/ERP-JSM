import { useFieldArray, useWatch } from 'react-hook-form';

import { useLoadFailure } from '../hooks/useLoadFailure';
import { useOpenCustomerDeposits } from '../hooks/useSalesInvoices';
import type { SalesInvoice, SalesInvoiceFormOptions } from '../lib/api/client';
import { depositRows } from '../lib/depositDeduction';
import { messages } from '../lib/messages';
import { chosenCustomerShare, customerDepositRefusal } from '../lib/salesInvoiceDeposits';
import { depositAmountPath, type SalesInvoiceValues } from '../lib/salesInvoiceForm';
import { DepositDeductions } from './DepositDeductions';
import type { DocumentPartProps } from './DocumentFormPage';
import { LoadFailed } from './LoadFailed';

const text = messages.salesInvoices;

/**
 * The Uang Muka Pelanggan of the chosen Pelanggan, under the lines of the form: which the invoice
 * deducts, by how much, and the PPN that goes with it. Nothing while the Pelanggan has none.
 */
export function SalesInvoiceDeposits({
  form,
  saved,
  currency,
  idPrefix,
}: DocumentPartProps<SalesInvoice, SalesInvoiceFormOptions, SalesInvoiceValues>) {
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
      refusal: open === undefined ? text.depositGone : customerDepositRefusal(open, invoiceDate),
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
        append({ customer_deposit_id: id, amount }, { shouldFocus: false });
      }}
      onRemove={remove}
    />
  );
}
