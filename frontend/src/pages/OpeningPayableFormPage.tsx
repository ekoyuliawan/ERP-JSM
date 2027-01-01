import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';

import { RefSelect } from '../components/DocumentFormFields';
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
import { openingPayableFormApi } from '../hooks/useOpeningPayables';
import type {
  OpeningPayable,
  OpeningPayableFormOptions,
  OpeningPayableInput,
} from '../lib/api/client';
import { linePath } from '../lib/documentForm';
import { messages } from '../lib/messages';
import {
  type OpeningPayableValues,
  emptyOldBill,
  newOpeningPayableValues,
  openingPayableFields,
  openingPayableInput,
  openingPayableSchema,
  openingPayableValues,
} from '../lib/openingPayableForm';
import { openingPayables } from '../lib/sourceDocuments';

const text = messages.openingPayables;
const editRoute = getRouteApi('/shell/purchasing/opening-payables/$openingPayableId/edit');

type PartProps = DocumentPartProps<OpeningPayable, OpeningPayableFormOptions, OpeningPayableValues>;

function DocumentHeader({ form, idPrefix }: PartProps) {
  return <OpeningHeader control={form.control} idPrefix={idPrefix} text={text} />;
}

type LineCellProps = DocumentLineProps<
  OpeningPayable,
  OpeningPayableFormOptions,
  OpeningPayableValues
>;

function VendorCell({ form, options, idPrefix, index }: LineCellProps) {
  return (
    <RefSelect
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, 'vendor_id')}
      label={text.vendorLabel}
      line={index + 1}
      required
      width="100%"
      shows="name"
      offered={options.vendors}
    />
  );
}

const lineColumns: readonly LineColumn<LineCellProps>[] = [
  { key: 'vendor', title: text.vendorLabel, required: true, Cell: VendorCell },
  openingNumberColumn<OpeningPayableValues>('vendor_bill_number', text.billNumberLabel),
  openingDateColumn<OpeningPayableValues>('bill_date', text.billDateLabel),
  openingDateColumn<OpeningPayableValues>('due_date', text.dueDateLabel),
  openingAmountColumn<OpeningPayableValues>('outstanding_amount', text.outstandingLabel, true),
];

function DocumentTotal({ form, currency }: PartProps) {
  return (
    <OpeningTotal
      control={form.control}
      currency={currency}
      idPrefix="opening-payable"
      label={text.totalLabel}
    />
  );
}

const openingPayableForm: DocumentFormDeclaration<
  OpeningPayable,
  OpeningPayableFormOptions,
  OpeningPayableValues,
  OpeningPayableInput
> = {
  document: openingPayables,
  text,
  idPrefix: 'opening-payable',
  fetchOptions: openingPayableFormApi.fetchOptions,
  create: openingPayableFormApi.create,
  update: openingPayableFormApi.update,
  resolver: (currency) => zodResolver(openingPayableSchema(currency)),
  defaults: (document, day) =>
    document === undefined ? newOpeningPayableValues(day) : openingPayableValues(document),
  fields: openingPayableFields,
  toInput: openingPayableInput,
  emptyLine: emptyOldBill,
  needsLine: { field: 'vendor_id', message: text.vendorRequired },
  held: (document) => document.lines.map((line) => line.vendor),
  focusFirstEmpty: ['document_date'],
  Header: DocumentHeader,
  framed: { columns: lineColumns, Total: DocumentTotal },
};

export function NewOpeningPayablePage() {
  return <DocumentFormPage form={openingPayableForm} />;
}

export function EditOpeningPayablePage() {
  const { openingPayableId } = editRoute.useParams();
  return <DocumentFormPage form={openingPayableForm} id={openingPayableId} />;
}
