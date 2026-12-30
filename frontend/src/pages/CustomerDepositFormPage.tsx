import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Typography } from 'antd';
import { useMemo } from 'react';
import { type Control, useWatch } from 'react-hook-form';

import { DateField, NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import { DueDateField } from '../components/DueDateField';
import { HeaderField, HeaderFields } from '../components/HeaderFields';
import { NotesField } from '../components/NotesField';
import { PaymentTermPanel } from '../components/PaymentTermPanel';
import { TextField } from '../components/TextField';
import { customerDepositFormApi } from '../hooks/useCustomerDeposits';
import type {
  Currency,
  CustomerDeposit,
  CustomerDepositFormOptions,
  CustomerDepositInput,
} from '../lib/api/client';
import {
  type CustomerDepositValues,
  customerDepositFields,
  customerDepositInput,
  customerDepositSchema,
  customerDepositValues,
  newCustomerDepositValues,
} from '../lib/customerDepositForm';
import { documentTotals, previewLine, taxRuleOf } from '../lib/lineTax';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { invoiceDueDate } from '../lib/salesInvoiceForm';
import { customerDeposits } from '../lib/sourceDocuments';

const text = messages.customerDeposits;
const editRoute = getRouteApi('/shell/sales/deposits/$customerDepositId/edit');

type PartProps = DocumentPartProps<
  CustomerDeposit,
  CustomerDepositFormOptions,
  CustomerDepositValues
>;

function chosenCustomer(options: CustomerDepositFormOptions, customerId: string) {
  return options.customers.find(({ id }) => id === customerId);
}

function DepositHeader({ form, options, saved, currency, idPrefix }: PartProps) {
  const { control } = form;
  const [customerId, invoiceDate] = useWatch({ control, name: ['customer_id', 'invoice_date'] });
  const customer = chosenCustomer(options, customerId);
  const due = invoiceDueDate(
    { customer_id: customerId, invoice_date: invoiceDate },
    customer,
    saved,
  );
  return (
    <HeaderFields>
      <HeaderField holds="name">
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="customer_id"
          label={text.customerLabel}
          id={`${idPrefix}-customer`}
          required
          width="100%"
          offered={options.customers}
        />
      </HeaderField>
      <HeaderField>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="invoice_date"
          label={text.invoiceDateLabel}
          id={`${idPrefix}-date`}
          required
        />
      </HeaderField>
      <HeaderField holds="read">
        <DueDateField id={`${idPrefix}-due-date`} due={due} customer={customer} text={text} />
      </HeaderField>
      <HeaderField holds="name">
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="description"
          label={text.descriptionLabel}
          required
        />
      </HeaderField>
      <HeaderField holds="amount">
        <NumberInput
          control={control}
          idPrefix={idPrefix}
          name="amount"
          label={text.amountLabel}
          id={`${idPrefix}-amount`}
          required
          width="100%"
          format={(amount) => formatAmount(amount, currency.minor_unit)}
        />
      </HeaderField>
      <HeaderField holds="code">
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="tax_code_id"
          label={text.taxCodeLabel}
          id={`${idPrefix}-tax-code`}
          placeholder={text.noTax}
          width="100%"
          offered={options.tax_codes}
          clearable
        />
      </HeaderField>
      <HeaderField holds="number">
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="customer_reference"
          label={text.customerReferenceLabel}
        />
      </HeaderField>
      <NotesField control={control} idPrefix={idPrefix} name="notes" label={text.notesLabel} />
    </HeaderFields>
  );
}

/** The Termin of the Customer chosen, without its discount, which no Uang Muka takes. */
function DepositAside({ form, options }: PartProps) {
  const customerId = useWatch({ control: form.control, name: 'customer_id' });
  const customer = chosenCustomer(options, customerId);
  const term = customer?.payment_term;
  return (
    <PaymentTermPanel
      term={term && { id: term.id, name: term.name, net_days: term.net_days }}
      text={text}
      note={customer?.billing_address}
      missing={customerId === '' ? text.termNoCustomer : text.termInactiveCustomer}
    />
  );
}

/** Whether the value lacks what Ajukan asks of it, which a Draf is saved without. */
function lacksValue(description: string, amount: string): boolean {
  return description.trim() === '' || amount.trim() === '';
}

/** The totals of the one value as the server will work them out, as the User types. */
function usePreview(
  control: Control<CustomerDepositValues>,
  options: CustomerDepositFormOptions,
  currency: Currency,
) {
  const rules = useMemo(
    () => new Map(options.tax_codes.map((t) => [t.id, taxRuleOf(t)])),
    [options],
  );
  const [description, amount, taxCodeId] = useWatch({
    control,
    name: ['description', 'amount', 'tax_code_id'],
  });
  // Only a complete value counts, as on the saved Draf.
  return documentTotals([
    lacksValue(description, amount)
      ? null
      : previewLine('1', amount, rules.get(taxCodeId) ?? null, currency),
  ]);
}

/** What a Customer that withholds PPh 23 is estimated to; nothing for another. */
function DepositTotals({ form, options, currency }: PartProps) {
  const totals = usePreview(form.control, options, currency);
  const customerId = useWatch({ control: form.control, name: 'customer_id' });
  return chosenCustomer(options, customerId)?.withholds_pph23 !== true ? null : (
    <DocumentTotals
      minorUnit={currency.minor_unit}
      rows={[
        {
          id: 'customer-deposit-estimated-pph23',
          label: text.estimatedPph23Label,
          amount: totals.estimatedPph23,
        },
      ]}
    >
      <Typography.Text type="secondary">{text.estimatedPph23Help}</Typography.Text>
    </DocumentTotals>
  );
}

/** The Total in the bar, with what it is worked out from; the saved Uang Muka shows the server's. */
function DepositTotal({ form, options, saved, currency }: PartProps) {
  const totals = usePreview(form.control, options, currency);
  const [description, amount] = useWatch({
    control: form.control,
    name: ['description', 'amount'],
  });
  // A new form is not provisional before anything is typed.
  const provisional =
    lacksValue(description, amount) &&
    (saved !== undefined || description.trim() !== '' || amount.trim() !== '');
  return (
    <TotalFigure
      before={[
        // Left out while provisional: a 0 under the Nominal just typed would read as lost.
        ...(provisional
          ? []
          : [{ id: 'customer-deposit-amount', label: text.amountLabel, amount: totals.subtotal }]),
        { id: 'customer-deposit-dpp', label: text.totalDppLabel, amount: totals.totalDpp },
        { id: 'customer-deposit-ppn', label: text.totalPpnLabel, amount: totals.totalPpn },
      ]}
      id="customer-deposit-total"
      label={provisional ? messages.documentForm.provisionalTotalLabel : text.totalLabel}
      amount={totals.total}
      minorUnit={currency.minor_unit}
    />
  );
}

function useDepositStanding({ form }: PartProps) {
  const [description, amount] = useWatch({
    control: form.control,
    name: ['description', 'amount'],
  });
  return lacksValue(description, amount)
    ? { blocks: true, lacking: messages.documentForm.incompleteLabel }
    : undefined;
}

const customerDepositForm: DocumentFormDeclaration<
  CustomerDeposit,
  CustomerDepositFormOptions,
  CustomerDepositValues,
  CustomerDepositInput
> = {
  document: customerDeposits,
  text,
  idPrefix: 'customer-deposit',
  fetchOptions: customerDepositFormApi.fetchOptions,
  create: customerDepositFormApi.create,
  update: customerDepositFormApi.update,
  resolver: (currency) => zodResolver(customerDepositSchema(currency)),
  defaults: (deposit, day) =>
    deposit === undefined ? newCustomerDepositValues(day) : customerDepositValues(deposit),
  fields: () => customerDepositFields,
  toInput: customerDepositInput,
  held: (deposit) => [deposit.customer, deposit.tax_code],
  focusFirstEmpty: ['customer_id', 'invoice_date', 'description', 'amount'],
  useStanding: useDepositStanding,
  Header: DepositHeader,
  framed: { Aside: DepositAside, Total: DepositTotal },
  Totals: DepositTotals,
};

export function NewCustomerDepositPage() {
  return <DocumentFormPage form={customerDepositForm} />;
}

export function EditCustomerDepositPage() {
  const { customerDepositId } = editRoute.useParams();
  return <DocumentFormPage form={customerDepositForm} id={customerDepositId} />;
}
