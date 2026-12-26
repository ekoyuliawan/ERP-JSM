import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Col, Typography } from 'antd';
import { useWatch } from 'react-hook-form';

import {
  DateField,
  LineDate,
  LineText,
  NumberInput,
  RefSelect,
} from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { TotalFigure } from '../components/DocumentTotals';
import { HeaderFields } from '../components/HeaderFields';
import type { LineColumn } from '../components/LineGrid';
import { TextField } from '../components/TextField';
import { openingReceivableFormApi } from '../hooks/useOpeningReceivables';
import type {
  OpeningReceivable,
  OpeningReceivableFormOptions,
  OpeningReceivableInput,
} from '../lib/api/client';
import { linePath } from '../lib/documentForm';
import { messages } from '../lib/messages';
import { formatAmount, parseAmount, sumAmounts } from '../lib/money';
import {
  type OpeningReceivableValues,
  emptyLine,
  newOpeningReceivableValues,
  openingReceivableFields,
  openingReceivableInput,
  openingReceivableSchema,
  openingReceivableValues,
} from '../lib/openingReceivableForm';
import { openingReceivables } from '../lib/sourceDocuments';

const text = messages.openingReceivables;
const editRoute = getRouteApi('/shell/sales/opening-receivables/$openingReceivableId/edit');

type PartProps = DocumentPartProps<
  OpeningReceivable,
  OpeningReceivableFormOptions,
  OpeningReceivableValues
>;

function DocumentHeader({ form, idPrefix }: PartProps) {
  const { control } = form;
  return (
    <>
      <HeaderFields>
        <Col span={6}>
          <DateField
            control={control}
            idPrefix={idPrefix}
            name="document_date"
            label={text.dateLabel}
            id="opening-receivable-date"
            required
          />
        </Col>
        <Col span={18}>
          <TextField
            control={control}
            idPrefix={idPrefix}
            name="notes"
            label={text.notesLabel}
            multiline
          />
        </Col>
      </HeaderFields>
      <Typography.Text type="secondary">{text.linesHelp}</Typography.Text>
    </>
  );
}

type LineCellProps = DocumentLineProps<
  OpeningReceivable,
  OpeningReceivableFormOptions,
  OpeningReceivableValues
>;

function CustomerCell({ form, options, idPrefix, index }: LineCellProps) {
  return (
    <RefSelect
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, 'customer_id')}
      label={text.customerLabel}
      line={index + 1}
      required
      width="100%"
      shows="name"
      offered={options.customers}
    />
  );
}

function InvoiceNumberCell({ form, idPrefix, index }: LineCellProps) {
  return (
    <LineText
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, 'invoice_number')}
      label={text.invoiceNumberLabel}
      line={index + 1}
      required
      width="100%"
    />
  );
}

/** A column for one of a line's two dates. */
function dateColumn(key: 'invoice_date' | 'due_date', title: string): LineColumn<LineCellProps> {
  return {
    key,
    title,
    required: true,
    width: 'var(--ant-date-column-width)',
    Cell: ({ form, idPrefix, index }) => (
      <LineDate
        control={form.control}
        idPrefix={idPrefix}
        name={linePath(index, key)}
        label={title}
        line={index + 1}
        required
        width="100%"
      />
    ),
  };
}

/** A column for one of a line's two amounts. */
function amountColumn(
  key: 'outstanding_amount' | 'estimated_pph23',
  title: string,
  required: boolean,
): LineColumn<LineCellProps> {
  return {
    key,
    title,
    required,
    align: 'end',
    width: 'var(--ant-amount-column-width)',
    Cell: ({ form, currency, idPrefix, index }) => (
      <NumberInput
        control={form.control}
        idPrefix={idPrefix}
        name={linePath(index, key)}
        label={title}
        line={index + 1}
        required={required}
        width="100%"
        format={(amount) => formatAmount(amount, currency.minor_unit)}
      />
    ),
  };
}

const lineColumns: readonly LineColumn<LineCellProps>[] = [
  {
    key: 'customer',
    title: text.customerLabel,
    required: true,
    holds: 'name',
    Cell: CustomerCell,
  },
  {
    key: 'invoice-number',
    title: text.invoiceNumberLabel,
    required: true,
    Cell: InvoiceNumberCell,
  },
  dateColumn('invoice_date', text.invoiceDateLabel),
  dateColumn('due_date', text.dueDateLabel),
  amountColumn('outstanding_amount', text.outstandingLabel, true),
  amountColumn('estimated_pph23', text.pph23Label, false),
];

/** What the rows typed so far add up to; a row not yet a valid amount counts as nothing. */
function DocumentTotal({ form, currency }: PartProps) {
  const lines = useWatch({ control: form.control, name: 'lines' });
  const total = sumAmounts(
    lines.flatMap((line) => {
      const amount = parseAmount(line.outstanding_amount);
      return amount === null ? [] : [amount];
    }),
  );
  return (
    <TotalFigure
      id="opening-receivable-total"
      label={text.totalLabel}
      amount={total}
      minorUnit={currency.minor_unit}
    />
  );
}

const openingReceivableForm: DocumentFormDeclaration<
  OpeningReceivable,
  OpeningReceivableFormOptions,
  OpeningReceivableValues,
  OpeningReceivableInput
> = {
  document: openingReceivables,
  text,
  idPrefix: 'opening-receivable',
  fetchOptions: openingReceivableFormApi.fetchOptions,
  create: openingReceivableFormApi.create,
  update: openingReceivableFormApi.update,
  resolver: (currency) => zodResolver(openingReceivableSchema(currency)),
  defaults: (document, day) =>
    document === undefined ? newOpeningReceivableValues(day) : openingReceivableValues(document),
  fields: openingReceivableFields,
  toInput: openingReceivableInput,
  emptyLine,
  held: (document) => document.lines.map((line) => line.customer),
  focusFirstEmpty: ['document_date'],
  Header: DocumentHeader,
  framed: { columns: lineColumns, Total: DocumentTotal },
};

export function NewOpeningReceivablePage() {
  return <DocumentFormPage form={openingReceivableForm} />;
}

export function EditOpeningReceivablePage() {
  const { openingReceivableId } = editRoute.useParams();
  return <DocumentFormPage form={openingReceivableForm} id={openingReceivableId} />;
}
