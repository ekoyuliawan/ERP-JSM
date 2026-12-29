import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Typography } from 'antd';

import { RefSelect } from '../components/DocumentFormFields';
import { HeaderNote } from '../components/HeaderFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import type { LineColumn } from '../components/LineGrid';
import {
  OpeningHeader,
  OpeningTotal,
  openingAmountColumn,
  openingDateColumn,
  openingNumberColumn,
} from '../components/OpeningBalanceForm';
import { openingReceivableFormApi } from '../hooks/useOpeningReceivables';
import type {
  OpeningReceivable,
  OpeningReceivableFormOptions,
  OpeningReceivableInput,
} from '../lib/api/client';
import { linePath } from '../lib/documentForm';
import { messages } from '../lib/messages';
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
  return (
    <>
      <OpeningHeader control={form.control} idPrefix={idPrefix} text={text} />
      <HeaderNote>
        <Typography.Text type="secondary">{text.collectorHelp}</Typography.Text>
      </HeaderNote>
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

const lineColumns: readonly LineColumn<LineCellProps>[] = [
  {
    key: 'customer',
    title: text.customerLabel,
    required: true,
    Cell: CustomerCell,
  },
  openingNumberColumn<OpeningReceivableValues>('invoice_number', text.invoiceNumberLabel),
  openingDateColumn<OpeningReceivableValues>('invoice_date', text.invoiceDateLabel),
  openingDateColumn<OpeningReceivableValues>('due_date', text.dueDateLabel),
  openingAmountColumn<OpeningReceivableValues>('outstanding_amount', text.outstandingLabel, true),
  openingAmountColumn<OpeningReceivableValues>('estimated_pph23', text.pph23Label, false),
];

function DocumentTotal({ form, currency }: PartProps) {
  return (
    <OpeningTotal
      control={form.control}
      currency={currency}
      idPrefix="opening-receivable"
      label={text.totalLabel}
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
