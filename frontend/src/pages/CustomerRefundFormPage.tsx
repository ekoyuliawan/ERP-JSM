import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Flex, Typography, theme } from 'antd';
import { useWatch } from 'react-hook-form';

import { DateField, NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { DocumentTotals } from '../components/DocumentTotals';
import { TextField } from '../components/TextField';
import { useCustomerCredit } from '../hooks/useCustomerCredit';
import { customerRefundFormApi } from '../hooks/useCustomerRefunds';
import type {
  CustomerRefund,
  CustomerRefundFormOptions,
  CustomerRefundInput,
} from '../lib/api/client';
import {
  type CustomerRefundValues,
  customerRefundFields,
  customerRefundInput,
  customerRefundSchema,
  customerRefundValues,
  newCustomerRefundValues,
} from '../lib/customerRefundForm';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, parseAmount, subtractAmounts } from '../lib/money';
import { customerRefunds } from '../lib/sourceDocuments';

const text = messages.customerRefunds;
const editRoute = getRouteApi('/shell/sales/customer-refunds/$customerRefundId/edit');
const idPrefix = 'customer-refund';

type PartProps = DocumentPartProps<CustomerRefund, CustomerRefundFormOptions, CustomerRefundValues>;

function RefundHeader({ form, options, currency }: PartProps) {
  const { token } = theme.useToken();
  const { control } = form;
  return (
    <>
      <Typography.Paragraph type="secondary">{text.help}</Typography.Paragraph>
      <Flex gap={token.marginMD} wrap>
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="customer_id"
          label={text.customerLabel}
          id={`${idPrefix}-customer`}
          width={280}
          offered={options.customers}
        />
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="cash_account_id"
          label={text.cashAccountLabel}
          id={`${idPrefix}-cash-account`}
          width={280}
          offered={options.cash_accounts}
        />
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="document_date"
          label={text.dateLabel}
          id={`${idPrefix}-date`}
        />
        <NumberInput
          control={control}
          idPrefix={idPrefix}
          name="amount"
          label={text.amountLabel}
          id={`${idPrefix}-amount`}
          width={200}
          format={(amount) => formatAmount(amount, currency.minor_unit)}
        />
        <Flex vertical flex={1}>
          <TextField
            control={control}
            idPrefix={idPrefix}
            name="reference"
            label={text.referenceLabel}
          />
        </Flex>
      </Flex>
      <TextField
        control={control}
        idPrefix={idPrefix}
        name="notes"
        label={text.notesLabel}
        multiline
      />
    </>
  );
}

/**
 * The Kredit Pelanggan the refund can draw (the sources dated no later than its date), and what
 * is left of it once the amount typed so far is paid back. An amount above it is only warned
 * about: Ajukan and Posting are what refuse it.
 */
function CreditTotals({ form, currency }: PartProps) {
  const { control } = form;
  const customerId = useWatch({ control, name: 'customer_id' });
  const date = useWatch({ control, name: 'document_date' });
  const amount = useWatch({ control, name: 'amount' });
  const credit = useCustomerCredit(customerId, date);
  const available = credit.data?.available;
  const format = (value: string) => formatAmount(value, currency.minor_unit);
  const left =
    available === undefined ? undefined : subtractAmounts(available, parseAmount(amount) ?? '0');
  const rows =
    available === undefined || left === undefined
      ? []
      : [
          {
            id: `${idPrefix}-credit-available`,
            label: text.creditAvailableLabel,
            amount: available,
          },
          { id: `${idPrefix}-credit-left`, label: text.creditLeftLabel, amount: left },
        ];
  return (
    <DocumentTotals rows={rows} minorUnit={currency.minor_unit}>
      {customerId === '' && (
        <Typography.Text type="secondary" role="status">
          {text.chooseCustomerAndDate}
        </Typography.Text>
      )}
      {credit.isError && (
        <Typography.Text type="danger" role="alert">
          {text.creditFailed}
        </Typography.Text>
      )}
      {available !== undefined && left !== undefined && compareAmounts(left, '0') < 0 && (
        <Typography.Text type="danger" role="status">
          {text.creditExceeds(format(available))}
        </Typography.Text>
      )}
    </DocumentTotals>
  );
}

const customerRefundForm: DocumentFormDeclaration<
  CustomerRefund,
  CustomerRefundFormOptions,
  CustomerRefundValues,
  CustomerRefundInput
> = {
  document: customerRefunds,
  text,
  idPrefix,
  fetchOptions: customerRefundFormApi.fetchOptions,
  create: customerRefundFormApi.create,
  update: customerRefundFormApi.update,
  resolver: (currency) => zodResolver(customerRefundSchema(currency)),
  defaults: (current, day) =>
    current === undefined ? newCustomerRefundValues(day) : customerRefundValues(current),
  fields: () => customerRefundFields,
  toInput: customerRefundInput,
  held: (current) => [current.customer, current.cash_account],
  Header: RefundHeader,
  Totals: CreditTotals,
};

export function NewCustomerRefundPage() {
  return <DocumentFormPage form={customerRefundForm} />;
}

export function EditCustomerRefundPage() {
  const { customerRefundId } = editRoute.useParams();
  return <DocumentFormPage form={customerRefundForm} id={customerRefundId} />;
}
