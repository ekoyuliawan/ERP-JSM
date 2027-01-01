import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Typography } from 'antd';
import { type Control, useWatch } from 'react-hook-form';

import { DateField, NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import { DueDateField } from '../components/DueDateField';
import { HeaderField, HeaderFields, HeaderPair } from '../components/HeaderFields';
import { NotesField } from '../components/NotesField';
import { PaymentTermPanel } from '../components/PaymentTermPanel';
import { PpnCollectedChoice } from '../components/PpnCollectedChoice';
import { TextField } from '../components/TextField';
import { customerDepositFormApi } from '../hooks/useCustomerDeposits';
import type {
  CustomerDeposit,
  CustomerDepositFormOptions,
  CustomerDepositInput,
} from '../lib/api/client';
import {
  type CustomerDepositValues,
  customerDepositFields,
  customerDepositInput,
  customerDepositSchema,
  customerDepositTotals,
  customerDepositValues,
  lacksDepositValue,
  newCustomerDepositValues,
} from '../lib/customerDepositForm';
import { messages } from '../lib/messages';
import { formatAmount, subtractAmounts } from '../lib/money';
import { invoiceDueDate, invoiceVatCollector } from '../lib/salesInvoiceForm';
import { customerDeposits } from '../lib/sourceDocuments';
import { collectedStanding, previewCollected } from '../lib/vatCollector';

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
          nameOnceChosen
          label={text.customerLabel}
          id={`${idPrefix}-customer`}
          required
          width="100%"
          offered={options.customers}
          // The choice of who collects the PPN is the old Pelanggan's.
          onChosen={() => {
            form.setValue('ppn_collected_by_customer', null, { shouldDirty: true });
          }}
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
      <HeaderPair>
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
      </HeaderPair>
      <NotesField control={control} idPrefix={idPrefix} name="notes" label={text.notesLabel} />
    </HeaderFields>
  );
}

/**
 * The Termin of the Customer chosen, without its discount, which no Uang Muka takes, and who pays
 * the PPN.
 */
function DepositAside({ form, options, saved, idPrefix }: PartProps) {
  const customerId = useWatch({ control: form.control, name: 'customer_id' });
  const customer = chosenCustomer(options, customerId);
  const term = customer?.payment_term;
  const totals = usePreview(form.control, options, saved);
  return (
    <>
      <PaymentTermPanel
        term={term && { id: term.id, name: term.name, net_days: term.net_days }}
        text={text}
        note={customer?.billing_address}
        missing={customerId === '' ? text.termNoCustomer : text.termInactiveCustomer}
      />
      <PpnCollectedChoice
        control={form.control}
        name="ppn_collected_by_customer"
        idPrefix={idPrefix}
        preview={totals}
        text={text}
      />
    </>
  );
}

/**
 * The value as the server will work it out, recomputed as the User types: its totals, and what is
 * left to bill once the Pelanggan pays its PPN itself.
 */
function usePreview(
  control: Control<CustomerDepositValues>,
  options: CustomerDepositFormOptions,
  saved: CustomerDeposit | undefined,
) {
  const [customerId, description, amount, tax_code_id, choice] = useWatch({
    control,
    name: ['customer_id', 'description', 'amount', 'tax_code_id', 'ppn_collected_by_customer'],
  });
  const totals = customerDepositTotals({ description, amount, tax_code_id }, options);
  const ppn = previewCollected(
    invoiceVatCollector(customerId, chosenCustomer(options, customerId), saved),
    totals,
    choice,
  );
  const ppnCollected = ppn.collected ? totals.totalPpn : '0';
  return {
    ...totals,
    ...ppn,
    ppnCollected,
    netTotal: subtractAmounts(totals.total, ppnCollected),
  };
}

/** Under the value: the PPN the Customer pays itself, and what it is estimated to withhold. */
function DepositTotals({ form, options, saved, currency }: PartProps) {
  const totals = usePreview(form.control, options, saved);
  const customerId = useWatch({ control: form.control, name: 'customer_id' });
  const withholds = chosenCustomer(options, customerId)?.withholds_pph23 === true;
  const rows = [
    ...(totals.collected
      ? [
          {
            id: 'customer-deposit-ppn-collected',
            label: text.ppnCollectedLabel,
            amount: totals.ppnCollected,
          },
        ]
      : []),
    ...(withholds
      ? [
          {
            id: 'customer-deposit-estimated-pph23',
            label: text.estimatedPph23Label,
            amount: totals.estimatedPph23,
          },
        ]
      : []),
  ];
  return rows.length === 0 ? null : (
    <DocumentTotals minorUnit={currency.minor_unit} rows={rows}>
      {withholds && <Typography.Text type="secondary">{text.estimatedPph23Help}</Typography.Text>}
    </DocumentTotals>
  );
}

/**
 * The Total in the bar with what it is worked out from, or the Tagihan bersih once the Pelanggan
 * collects the PPN; the saved Uang Muka shows the server's.
 */
function DepositTotal({ form, options, saved, currency }: PartProps) {
  const totals = usePreview(form.control, options, saved);
  const [description, amount] = useWatch({
    control: form.control,
    name: ['description', 'amount'],
  });
  // A new form is not provisional before anything is typed.
  const provisional =
    lacksDepositValue(description, amount) &&
    (saved !== undefined || description.trim() !== '' || amount.trim() !== '');
  const before = [
    // Left out while provisional: a 0 under the Nominal just typed would read as lost.
    ...(provisional
      ? []
      : [{ id: 'customer-deposit-amount', label: text.amountLabel, amount: totals.subtotal }]),
    { id: 'customer-deposit-dpp', label: text.totalDppLabel, amount: totals.totalDpp },
    { id: 'customer-deposit-ppn', label: text.totalPpnLabel, amount: totals.totalPpn },
  ];
  const total = {
    id: 'customer-deposit-total',
    label: provisional ? messages.documentForm.provisionalTotalLabel : text.totalLabel,
    amount: totals.total,
  };
  return totals.collected ? (
    <TotalFigure
      before={[...before, total]}
      id="customer-deposit-net-total"
      label={text.netTotalLabel}
      amount={totals.netTotal}
      minorUnit={currency.minor_unit}
    />
  ) : (
    <TotalFigure before={before} {...total} minorUnit={currency.minor_unit} />
  );
}

function useDepositStanding({ form, options, saved }: PartProps) {
  const [description, amount] = useWatch({
    control: form.control,
    name: ['description', 'amount'],
  });
  const ppn = collectedStanding(usePreview(form.control, options, saved), text);
  const lacking = lacksDepositValue(description, amount)
    ? messages.documentForm.incompleteLabel
    : undefined;
  return {
    ...(lacking === undefined ? {} : { lacking }),
    blocks: lacking !== undefined || ppn.blocks,
    notes: ppn.notes,
  };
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
  // Its one line: a Draf may leave them blank, Ajukan may not.
  needsFilled: [
    { field: 'description', message: text.descriptionRequired },
    { field: 'amount', message: text.amountRequired },
  ],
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
