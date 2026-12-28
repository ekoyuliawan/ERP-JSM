import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Col, Typography } from 'antd';
import { useMemo } from 'react';
import { type Control, useWatch } from 'react-hook-form';

import { DateField, NumberInput, ReadField, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import { HeaderFields } from '../components/HeaderFields';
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
import { formatDate } from '../lib/dates';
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
      <Col span={12}>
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
      </Col>
      <Col span={6}>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="invoice_date"
          label={text.invoiceDateLabel}
          id={`${idPrefix}-date`}
          required
        />
      </Col>
      <Col span={6}>
        <ReadField
          id={`${idPrefix}-due-date`}
          label={text.dueDateLabel}
          note={
            due === undefined || customer === undefined
              ? undefined
              : text.dueFollowsTerm(customer.payment_term.name)
          }
        >
          {due !== undefined && formatDate(due)}
        </ReadField>
      </Col>
      <Col span={12}>
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="customer_reference"
          label={text.customerReferenceLabel}
        />
      </Col>
      <Col span={12}>
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="notes"
          label={text.notesLabel}
          multiline
        />
      </Col>
      <Col span={12}>
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="description"
          label={text.descriptionLabel}
          required
        />
      </Col>
      <Col span={6}>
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
      </Col>
      <Col span={6}>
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
      </Col>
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
  const [amount, taxCodeId] = useWatch({ control, name: ['amount', 'tax_code_id'] });
  return documentTotals([previewLine('1', amount, rules.get(taxCodeId) ?? null, currency)]);
}

function DepositTotals({ form, options, currency }: PartProps) {
  const totals = usePreview(form.control, options, currency);
  const customerId = useWatch({ control: form.control, name: 'customer_id' });
  const withholds = chosenCustomer(options, customerId)?.withholds_pph23 === true;
  return (
    <DocumentTotals
      minorUnit={currency.minor_unit}
      rows={[
        { id: 'customer-deposit-amount', label: text.amountLabel, amount: totals.subtotal },
        { id: 'customer-deposit-dpp', label: text.totalDppLabel, amount: totals.totalDpp },
        { id: 'customer-deposit-ppn', label: text.totalPpnLabel, amount: totals.totalPpn },
        ...(withholds
          ? [
              {
                id: 'customer-deposit-estimated-pph23',
                label: text.estimatedPph23Label,
                amount: totals.estimatedPph23,
              },
            ]
          : []),
      ]}
    >
      {withholds && <Typography.Text type="secondary">{text.estimatedPph23Help}</Typography.Text>}
      <Typography.Text type="secondary">{text.previewHelp}</Typography.Text>
    </DocumentTotals>
  );
}

/** The Total, in the bar; the saved Uang Muka shows the server's own number. */
function DepositTotal({ form, options, currency }: PartProps) {
  const totals = usePreview(form.control, options, currency);
  return (
    <TotalFigure
      id="customer-deposit-total"
      label={text.totalLabel}
      amount={totals.total}
      minorUnit={currency.minor_unit}
    />
  );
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
