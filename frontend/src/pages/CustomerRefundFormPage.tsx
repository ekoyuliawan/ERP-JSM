import { getRouteApi } from '@tanstack/react-router';
import { Typography } from 'antd';
import { useWatch } from 'react-hook-form';

import { NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { DocumentTotals } from '../components/DocumentTotals';
import { HeaderField, HeaderFields, HeaderNote } from '../components/HeaderFields';
import { LoadFailed } from '../components/LoadFailed';
import { MoneyHeaderFields } from '../components/MoneyHeaderFields';
import { NominalTotal } from '../components/NominalTotal';
import { SettledWarning } from '../components/SettledWarning';
import { useCustomerCredit } from '../hooks/useCustomerCredit';
import { customerRefundFormApi } from '../hooks/useCustomerRefunds';
import { useLoadFailure } from '../hooks/useLoadFailure';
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
import { moneyHeaderControl, nominalControl } from '../lib/documentForm';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, parseAmount, subtractAmounts } from '../lib/money';
import { customerRefunds } from '../lib/sourceDocuments';

const text = messages.customerRefunds;
const editRoute = getRouteApi('/shell/sales/customer-refunds/$customerRefundId/edit');
const idPrefix = 'customer-refund';

type PartProps = DocumentPartProps<CustomerRefund, CustomerRefundFormOptions, CustomerRefundValues>;

function RefundHeader({ form, options, currency }: PartProps) {
  const { control } = form;
  return (
    <>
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
          />
        </HeaderField>
        <HeaderField holds="cashAccount">
          <RefSelect
            control={control}
            idPrefix={idPrefix}
            name="cash_account_id"
            label={text.cashAccountLabel}
            id={`${idPrefix}-cash-account`}
            required
            width="100%"
            offered={options.cash_accounts}
            nameOnceChosen
          />
        </HeaderField>
      </HeaderFields>
      {/* Who and from which Rekening have a line of their own: a Rekening wide enough for its name
          left Catatan alone on a second one (#806). */}
      <HeaderFields short>
        <MoneyHeaderFields
          control={moneyHeaderControl(control)}
          idPrefix={idPrefix}
          text={text}
          beside={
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
          }
        />
      </HeaderFields>
      <HeaderNote>{text.help}</HeaderNote>
    </>
  );
}

/** The Nominal as the Total in the bar, as the refund's page leads with it. */
function RefundTotal({ form, currency }: PartProps) {
  return (
    <NominalTotal
      control={nominalControl(form.control)}
      idPrefix={idPrefix}
      label={text.amountLabel}
      minorUnit={currency.minor_unit}
    />
  );
}

/** The Kredit Pelanggan the refund can draw, and what the amount typed so far leaves of it. */
function useRefundCredit({ form }: PartProps) {
  const { control } = form;
  const customerId = useWatch({ control, name: 'customer_id' });
  const date = useWatch({ control, name: 'document_date' });
  const amount = useWatch({ control, name: 'amount' });
  const credit = useCustomerCredit(customerId, date);
  const available = credit.data?.available;
  const left =
    available === undefined ? undefined : subtractAmounts(available, parseAmount(amount) ?? '0');
  return { customerId, credit, available, left };
}

function useRefundStanding(props: PartProps) {
  const { left } = useRefundCredit(props);
  return { blocks: left !== undefined && compareAmounts(left, '0') < 0 };
}

/**
 * The Kredit Pelanggan the refund can draw (the sources dated no later than its date), and what
 * is left of it once the amount typed so far is paid back. An amount above it is only warned
 * about: Ajukan and Posting are what refuse it.
 */
function CreditTotals(props: PartProps) {
  const { currency } = props;
  const { customerId, credit, available, left } = useRefundCredit(props);
  // Kept while Coba lagi loads it again, so the button stays where the User pressed it.
  const failure = useLoadFailure(credit);
  const format = (value: string) => formatAmount(value, currency.minor_unit);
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
    <>
      {failure !== null && <LoadFailed message={text.creditFailed} retry={[credit]} />}
      <DocumentTotals rows={rows} minorUnit={currency.minor_unit}>
        {customerId === '' && (
          <Typography.Text type="secondary" role="status">
            {text.chooseCustomerAndDate}
          </Typography.Text>
        )}
        <SettledWarning
          type="danger"
          message={
            available !== undefined && left !== undefined && compareAmounts(left, '0') < 0
              ? text.creditExceeds(format(available))
              : null
          }
        />
      </DocumentTotals>
    </>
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
  schema: (currency) => customerRefundSchema(currency),
  defaults: (current, day) =>
    current === undefined ? newCustomerRefundValues(day) : customerRefundValues(current),
  fields: () => customerRefundFields,
  toInput: customerRefundInput,
  held: (current) => [current.customer, current.cash_account],
  focusFirstEmpty: ['customer_id', 'cash_account_id', 'document_date', 'amount'],
  useStanding: useRefundStanding,
  Header: RefundHeader,
  framed: { Total: RefundTotal },
  Totals: CreditTotals,
};

export function NewCustomerRefundPage() {
  return <DocumentFormPage form={customerRefundForm} />;
}

export function EditCustomerRefundPage() {
  const { customerRefundId } = editRoute.useParams();
  return <DocumentFormPage form={customerRefundForm} id={customerRefundId} />;
}
