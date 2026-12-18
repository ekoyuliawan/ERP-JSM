import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Flex, Typography, theme } from 'antd';
import { type Control, useWatch } from 'react-hook-form';

import { DateField, LineText, NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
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
      <Flex vertical>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="document_date"
          label={text.dateLabel}
          id="opening-receivable-date"
        />
      </Flex>
      <TextField
        control={control}
        idPrefix={idPrefix}
        name="notes"
        label={text.notesLabel}
        multiline
      />
      <Typography.Paragraph type="secondary">{text.linesHelp}</Typography.Paragraph>
    </>
  );
}

function DocumentLine({
  form,
  options,
  currency,
  idPrefix,
  index,
}: DocumentLineProps<OpeningReceivable, OpeningReceivableFormOptions, OpeningReceivableValues>) {
  const no = index + 1;
  const { control } = form;
  const format = (amount: string) => formatAmount(amount, currency.minor_unit);
  return (
    <>
      <RefSelect
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'customer_id')}
        label={text.customerLabel}
        line={no}
        width={240}
        offered={options.customers}
      />
      <LineText
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'invoice_number')}
        label={text.invoiceNumberLabel}
        line={no}
        width={170}
      />
      <LineText
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'invoice_date')}
        label={text.invoiceDateLabel}
        line={no}
        width={160}
        type="date"
      />
      <LineText
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'due_date')}
        label={text.dueDateLabel}
        line={no}
        width={160}
        type="date"
      />
      <NumberInput
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'outstanding_amount')}
        label={text.outstandingLabel}
        line={no}
        width={170}
        format={format}
      />
      <NumberInput
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'estimated_pph23')}
        label={text.pph23Label}
        line={no}
        width={150}
        format={format}
      />
    </>
  );
}

interface TotalProps {
  control: Control<OpeningReceivableValues>;
  minorUnit: number;
}

/** What the rows typed so far add up to; a row not yet a valid amount counts as nothing. */
function PreviewTotal({ control, minorUnit }: TotalProps) {
  const { token } = theme.useToken();
  const lines = useWatch({ control, name: 'lines' });
  const total = sumAmounts(
    lines.flatMap((line) => {
      const amount = parseAmount(line.outstanding_amount);
      return amount === null ? [] : [amount];
    }),
  );
  return (
    <Flex vertical align="end" style={{ marginBottom: token.marginMD }}>
      <span style={{ whiteSpace: 'nowrap' }}>
        <span id="opening-receivable-total">{text.totalLabel}</span>:{' '}
        <output aria-labelledby="opening-receivable-total">{formatAmount(total, minorUnit)}</output>
      </span>
    </Flex>
  );
}

function DocumentTotal({ form, currency }: PartProps) {
  return <PreviewTotal control={form.control} minorUnit={currency.minor_unit} />;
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
  Header: DocumentHeader,
  Line: DocumentLine,
  Totals: DocumentTotal,
};

export function NewOpeningReceivablePage() {
  return <DocumentFormPage form={openingReceivableForm} />;
}

export function EditOpeningReceivablePage() {
  const { openingReceivableId } = editRoute.useParams();
  return <DocumentFormPage form={openingReceivableForm} id={openingReceivableId} />;
}
