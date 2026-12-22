import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Button, Flex, Select, Typography, theme } from 'antd';
import { type Control, useWatch } from 'react-hook-form';

import { DateField, NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { FormField } from '../components/FormField';
import { FormTotals } from '../components/FormTotals';
import { TextField } from '../components/TextField';
import { useCustomerCredit } from '../hooks/useCustomerCredit';
import { customerPaymentFormApi, useOpenInvoices } from '../hooks/useCustomerPayments';
import type {
  CustomerPayment,
  CustomerPaymentFormOptions,
  CustomerPaymentInput,
} from '../lib/api/client';
import {
  type CustomerPaymentValues,
  allocatedCash,
  cashDifference,
  creditUsedOf,
  creditUsedTotal,
  customerPaymentFields,
  customerPaymentInput,
  customerPaymentSchema,
  customerPaymentValues,
  discountOf,
  discountTotal,
  emptyLine,
  expectedDeductions,
  linesForOpenInvoices,
  newCustomerPaymentValues,
  withheldOf,
  withheldTotal,
} from '../lib/customerPaymentForm';
import { formatDate } from '../lib/dates';
import { lineAt, linePath } from '../lib/documentForm';
import { messages } from '../lib/messages';
import {
  compareAmounts,
  formatAmount,
  isPositive,
  optionalAmount,
  parseAmount,
  subtractAmounts,
} from '../lib/money';
import { customerPayments } from '../lib/sourceDocuments';

const text = messages.customerPayments;
const editRoute = getRouteApi('/shell/sales/customer-payments/$customerPaymentId/edit');

type PartProps = DocumentPartProps<
  CustomerPayment,
  CustomerPaymentFormOptions,
  CustomerPaymentValues
>;

/** Fills the lines with the invoices the Pelanggan has open on the date, in due-date order. */
function LoadOpenInvoices({ form, currency }: PartProps) {
  const { control, getValues, setValue } = form;
  const customerId = useWatch({ control, name: 'customer_id' });
  const date = useWatch({ control, name: 'document_date' });
  const open = useOpenInvoices(customerId, date);
  const ready = customerId !== '' && date !== '';
  const load = () => {
    const invoices = open.data ?? [];
    const lines = linesForOpenInvoices(invoices, getValues('cash_received'), currency.minor_unit);
    setValue('lines', lines, { shouldDirty: true });
    if (parseAmount(getValues('cash_received')) === null) {
      setValue('cash_received', formatAmount(allocatedCash(lines), currency.minor_unit), {
        shouldDirty: true,
      });
    }
  };
  return (
    <Flex vertical gap={4} style={{ marginBottom: 16 }}>
      <Flex gap={8} align="center" wrap>
        <Button
          aria-describedby="customer-payment-load-help"
          disabled={!ready || open.isFetching}
          onClick={load}
        >
          {text.loadOpenInvoices}
        </Button>
        <Typography.Text id="customer-payment-load-help" type="secondary">
          {ready ? text.loadOpenInvoicesHelp : text.chooseCustomerAndDate}
        </Typography.Text>
      </Flex>
      {open.isError && (
        <Typography.Text type="danger" role="alert">
          {text.openInvoicesFailed}
        </Typography.Text>
      )}
      {open.data?.length === 0 && (
        <Typography.Text type="warning" role="status">
          {text.noOpenInvoices}
        </Typography.Text>
      )}
    </Flex>
  );
}

function DocumentHeader(props: PartProps) {
  const { form, options, idPrefix, currency } = props;
  const { control, setValue } = form;
  const { token } = theme.useToken();
  return (
    <>
      <Flex gap={token.marginMD} wrap>
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="customer_id"
          label={text.customerLabel}
          id="customer-payment-customer"
          width={280}
          offered={options.customers}
          onChosen={() => {
            // Another Pelanggan's invoices are no use here: the lines start over.
            setValue('lines', [], { shouldDirty: true });
          }}
        />
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="cash_account_id"
          label={text.cashAccountLabel}
          id="customer-payment-cash-account"
          width={280}
          offered={options.cash_accounts}
        />
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="document_date"
          label={text.dateLabel}
          id="customer-payment-date"
        />
        <NumberInput
          control={control}
          idPrefix={idPrefix}
          name="cash_received"
          label={text.cashReceivedLabel}
          id="customer-payment-cash-received"
          width={200}
          format={(amount) => formatAmount(amount, currency.minor_unit)}
        />
      </Flex>
      <Flex gap={token.marginMD} wrap>
        <Flex vertical flex={1}>
          <TextField
            control={control}
            idPrefix={idPrefix}
            name="reference"
            label={text.referenceLabel}
          />
        </Flex>
        <Flex vertical flex={1}>
          <TextField
            control={control}
            idPrefix={idPrefix}
            name="notes"
            label={text.notesLabel}
            multiline
          />
        </Flex>
      </Flex>
      <Typography.Paragraph type="secondary">{text.linesHelp}</Typography.Paragraph>
      <LoadOpenInvoices {...props} />
    </>
  );
}

/** A figure of a row that differs from what was expected of it: told, never refused. */
function LineWarning({ children }: { children: string }) {
  return (
    <Typography.Text type="warning" role="status" style={{ lineHeight: '32px' }}>
      {children}
    </Typography.Text>
  );
}

function DocumentLine({
  form,
  currency,
  idPrefix,
  index,
}: DocumentLineProps<CustomerPayment, CustomerPaymentFormOptions, CustomerPaymentValues>) {
  const no = index + 1;
  const { control, getValues, setValue } = form;
  const customerId = useWatch({ control, name: 'customer_id' });
  const date = useWatch({ control, name: 'document_date' });
  const open = useOpenInvoices(customerId, date);
  const line = useWatch({ control, name: lineAt(index) });
  const format = (amount: string) => formatAmount(amount, currency.minor_unit);
  // An invoice already on another line is not offered here.
  const taken = new Set(getValues('lines').map(({ invoice_id }) => invoice_id));
  const remaining = remainingAfter(line.outstanding, line.cash, [
    discountOf(line),
    withheldOf(line),
    creditUsedOf(line),
  ]);
  const estimated = line.estimated_pph23;
  const differs = estimated !== '' && compareAmounts(withheldOf(line), estimated) !== 0;
  // What loading the invoice on this date would fill in; unknown while it is not among the open ones.
  const openInvoice = open.data?.find(({ id }) => id === line.invoice_id);
  const termDiscount = openInvoice === undefined ? null : expectedDeductions(openInvoice).discount;
  return (
    <>
      <FormField control={control} name={linePath(index, 'invoice_id')} idPrefix={idPrefix}>
        {(field, describedBy) =>
          line.invoice_id === '' ? (
            <Select
              ref={field.ref}
              aria-label={messages.documentForm.inLine(text.invoiceLabel, no)}
              placeholder={text.chooseInvoice}
              style={{ width: 360 }}
              showSearch={{ optionFilterProp: 'label' }}
              options={(open.data ?? [])
                .filter((invoice) => !taken.has(invoice.id))
                .map((invoice) => ({
                  value: invoice.id,
                  label: text.openInvoiceOption(
                    invoice.number,
                    text.invoiceKind[invoice.kind],
                    format(invoice.outstanding),
                  ),
                }))}
              onChange={(id: string) => {
                const chosen = open.data?.find((invoice) => invoice.id === id);
                if (chosen !== undefined) {
                  field.onChange(chosen.id);
                  setValue(linePath(index, 'invoice_kind'), chosen.kind);
                  setValue(linePath(index, 'number'), chosen.number);
                  setValue(linePath(index, 'due_date'), chosen.due_date);
                  setValue(linePath(index, 'outstanding'), chosen.outstanding);
                  setValue(linePath(index, 'estimated_pph23'), chosen.estimated_pph23);
                  const { discount, withheld } = expectedDeductions(chosen);
                  setValue(
                    linePath(index, 'discount'),
                    optionalAmount(discount, currency.minor_unit),
                  );
                  setValue(
                    linePath(index, 'pph23_withheld'),
                    optionalAmount(withheld, currency.minor_unit),
                  );
                }
              }}
              {...describedBy}
            />
          ) : (
            // Focusable, so an error the server puts on the chosen invoice can focus it.
            <span
              ref={field.ref}
              tabIndex={-1}
              {...describedBy}
              style={{ display: 'inline-block', minWidth: 360, lineHeight: '32px' }}
            >
              {text.invoiceLabel} {line.number} ({text.invoiceKind[line.invoice_kind]})
              {line.due_date === '' ? '' : `, ${text.dueDateLabel} ${formatDate(line.due_date)}`}
              {line.outstanding === ''
                ? ''
                : `, ${text.outstandingLabel} ${format(line.outstanding)}`}
            </span>
          )
        }
      </FormField>
      <NumberInput
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'cash')}
        label={text.cashLabel}
        line={no}
        width={170}
        format={format}
      />
      <NumberInput
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'discount')}
        label={text.discountLabel}
        line={no}
        width={170}
        format={format}
      />
      <NumberInput
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'pph23_withheld')}
        label={text.pph23Label}
        line={no}
        width={170}
        format={format}
      />
      <NumberInput
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'credit_used')}
        label={text.creditUsedLabel}
        line={no}
        width={170}
        format={format}
      />
      {termDiscount !== null && compareAmounts(discountOf(line), termDiscount) !== 0 && (
        <LineWarning>{text.discountDiffers(format(termDiscount))}</LineWarning>
      )}
      {differs && <LineWarning>{text.pph23Differs(format(estimated))}</LineWarning>}
      {remaining !== null && (
        <span
          style={{ lineHeight: '32px', minWidth: 190, whiteSpace: 'nowrap' }}
          aria-label={messages.documentForm.inLine(text.remainingAfterLabel, no)}
        >
          {text.remainingAfterLabel}:{' '}
          {compareAmounts(remaining, '0') < 0 ? (
            <Typography.Text type="danger">{format(remaining)}</Typography.Text>
          ) : (
            format(remaining)
          )}
        </span>
      )}
    </>
  );
}

/** What is left of the invoice once this row's Tunai and deductions settle their part; null before an invoice is chosen. */
function remainingAfter(
  outstanding: string,
  cash: string,
  deductions: readonly string[],
): string | null {
  return outstanding === ''
    ? null
    : deductions.reduce(subtractAmounts, subtractAmounts(outstanding, parseAmount(cash) ?? '0'));
}

interface TotalProps {
  control: Control<CustomerPaymentValues>;
  minorUnit: number;
}

/**
 * What the rows typed so far add up to against the Tunai received: Ajukan needs the Tunai received
 * to reach the Tunai of the rows, and what it exceeds them by is the Lebih bayar, which becomes
 * Kredit Pelanggan. The Kredit Pelanggan the Pelanggan has available is shown beside the Kredit
 * dipakai, which may not exceed it.
 */
function PreviewTotals({ control, minorUnit }: TotalProps) {
  const lines = useWatch({ control, name: 'lines' });
  const received = useWatch({ control, name: 'cash_received' });
  const customerId = useWatch({ control, name: 'customer_id' });
  const date = useWatch({ control, name: 'document_date' });
  const credit = useCustomerCredit(customerId, date);
  const allocated = allocatedCash(lines);
  const difference = cashDifference(received, lines);
  const overpayment = isPositive(difference) ? difference : '0';
  const creditUsed = creditUsedTotal(lines);
  const available = credit.data?.available;
  const format = (amount: string) => formatAmount(amount, minorUnit);
  const rows = [
    { id: 'customer-payment-allocated', label: text.allocatedLabel, amount: allocated },
    {
      id: 'customer-payment-discount',
      label: text.discountTotalLabel,
      amount: discountTotal(lines),
    },
    { id: 'customer-payment-pph23', label: text.pph23TotalLabel, amount: withheldTotal(lines) },
    { id: 'customer-payment-credit-used', label: text.creditUsedTotalLabel, amount: creditUsed },
    { id: 'customer-payment-difference', label: text.differenceLabel, amount: difference },
    { id: 'customer-payment-overpayment', label: text.overpaymentLabel, amount: overpayment },
    ...(available === undefined
      ? []
      : [
          {
            id: 'customer-payment-credit-available',
            label: text.creditAvailableLabel,
            amount: available,
          },
        ]),
  ];
  return (
    <FormTotals rows={rows} minorUnit={minorUnit}>
      {credit.isError && (
        <Typography.Text type="danger" role="alert">
          {text.creditFailed}
        </Typography.Text>
      )}
      {isPositive(overpayment) && (
        <Typography.Text type="warning" role="status">
          {text.overpaymentWarning(format(overpayment))}
        </Typography.Text>
      )}
      {compareAmounts(difference, '0') < 0 && (
        <Typography.Text type="danger" role="status">
          {text.cashShort(format(subtractAmounts('0', difference)))}
        </Typography.Text>
      )}
      {available !== undefined && compareAmounts(creditUsed, available) > 0 && (
        <Typography.Text type="danger" role="status">
          {text.creditExceeds(format(available))}
        </Typography.Text>
      )}
    </FormTotals>
  );
}

function DocumentTotal({ form, currency }: PartProps) {
  return <PreviewTotals control={form.control} minorUnit={currency.minor_unit} />;
}

const customerPaymentForm: DocumentFormDeclaration<
  CustomerPayment,
  CustomerPaymentFormOptions,
  CustomerPaymentValues,
  CustomerPaymentInput
> = {
  document: customerPayments,
  text,
  idPrefix: 'customer-payment',
  fetchOptions: customerPaymentFormApi.fetchOptions,
  create: customerPaymentFormApi.create,
  update: customerPaymentFormApi.update,
  resolver: (currency) => zodResolver(customerPaymentSchema(currency)),
  defaults: (document, day) =>
    document === undefined ? newCustomerPaymentValues(day) : customerPaymentValues(document),
  fields: customerPaymentFields,
  toInput: customerPaymentInput,
  emptyLine,
  held: (document) => [document.customer, document.cash_account],
  Header: DocumentHeader,
  Line: DocumentLine,
  Totals: DocumentTotal,
};

export function NewCustomerPaymentPage() {
  return <DocumentFormPage form={customerPaymentForm} />;
}

export function EditCustomerPaymentPage() {
  const { customerPaymentId } = editRoute.useParams();
  return <DocumentFormPage form={customerPaymentForm} id={customerPaymentId} />;
}
