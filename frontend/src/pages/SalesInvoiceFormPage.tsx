import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Alert, Button, Col, Typography, theme } from 'antd';
import { useMemo, useState } from 'react';
import { type Control, useWatch } from 'react-hook-form';

import { Amount } from '../components/Amount';
import { DateField, LineText, NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { Forbidden } from '../components/Forbidden';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import { HeaderFields } from '../components/HeaderFields';
import type { LineColumn } from '../components/LineGrid';
import { PaymentTermPanel } from '../components/PaymentTermPanel';
import { RequirePermission } from '../components/RequirePermission';
import { TextField } from '../components/TextField';
import { Loading, Unavailable } from '../components/Unavailable';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { salesInvoiceFormApi } from '../hooks/useSalesInvoices';
import { useDocumentFormOptions, useSourceDocument } from '../hooks/useSourceDocument';
import type {
  InvoiceCustomer,
  SalesInvoice,
  SalesInvoiceFormOptions,
  SalesInvoiceInput,
} from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { addDays, isDate, today } from '../lib/dates';
import { lineAt, linePath } from '../lib/documentForm';
import { type TaxRule, documentTotals, previewLine, taxRuleOf } from '../lib/lineTax';
import { messages } from '../lib/messages';
import { formatAmount, formatQuantity } from '../lib/money';
import { documentFailure } from '../lib/queryState';
import {
  type SalesInvoiceLineValues,
  type SalesInvoiceValues,
  emptyLine,
  estimatedPph23Caption,
  newSalesInvoiceValues,
  salesInvoiceCopy,
  salesInvoiceFields,
  salesInvoiceInput,
  salesInvoiceSchema,
  salesInvoiceValues,
} from '../lib/salesInvoiceForm';
import { cycleText, documentPermission, salesInvoices } from '../lib/sourceDocuments';

const text = messages.salesInvoices;
const { inLine } = messages.documentForm;
const editRoute = getRouteApi('/shell/sales/invoices/$salesInvoiceId/edit');
const newRoute = getRouteApi('/shell/sales/invoices/new');

type PartProps = DocumentPartProps<SalesInvoice, SalesInvoiceFormOptions, SalesInvoiceValues>;

/** What the form knows of the choices, for looking one up by id. */
interface Catalog {
  customers: Map<string, InvoiceCustomer>;
  items: Map<string, { name: string; unit: string; defaultTaxCodeId?: string }>;
  rules: Map<string, TaxRule>;
  /** Ids of the Customers on offer that withhold PPh 23. */
  withholders: Set<string>;
}

function catalogOf(options: SalesInvoiceFormOptions, invoice?: SalesInvoice): Catalog {
  const items = new Map<string, { name: string; unit: string; defaultTaxCodeId?: string }>(
    // A held Item no longer offered keeps the unit the invoice copied from it.
    (invoice?.lines ?? []).map((line) => [line.item.id, { name: line.item.name, unit: line.unit }]),
  );
  for (const item of options.items) {
    items.set(item.id, {
      name: item.name,
      unit: item.unit,
      ...(item.default_tax_code_id === undefined
        ? {}
        : { defaultTaxCodeId: item.default_tax_code_id }),
    });
  }
  return {
    customers: new Map(options.customers.map((c) => [c.id, c])),
    items,
    rules: new Map(options.tax_codes.map((t) => [t.id, taxRuleOf(t)])),
    withholders: new Set(options.customers.filter((c) => c.withholds_pph23).map((c) => c.id)),
  };
}

/** When the Customer's Termin pembayaran makes an invoice of this date fall due, if both are known. */
function termDueDate(catalog: Catalog, customerId: string, invoiceDate: string) {
  const term = catalog.customers.get(customerId)?.payment_term;
  return term === undefined || !isDate(invoiceDate)
    ? undefined
    : addDays(invoiceDate, term.net_days);
}

/** The catalog of the form's choices, built once for them rather than on every line. */
function useCatalog(options: SalesInvoiceFormOptions, saved: SalesInvoice | undefined) {
  return useMemo(() => catalogOf(options, saved), [options, saved]);
}

function InvoiceHeader({ form, options, saved, idPrefix }: PartProps) {
  const { control, setValue, getValues, setFocus } = form;
  const catalog = useCatalog(options, saved);
  const [customerId, invoiceDate, dueDate] = useWatch({
    control,
    name: ['customer_id', 'invoice_date', 'due_date'],
  });
  // Whether the User wrote the due date, which then stays theirs. A Draf that does not fall due
  // as the Termin pembayaran says was written so.
  const [written, setWritten] = useState(() => {
    if (saved === undefined) {
      return false;
    }
    const following = termDueDate(catalog, saved.customer.id, saved.invoice_date);
    return following !== undefined && following !== saved.due_date;
  });
  // Else it follows the Termin pembayaran from the invoice date, as Customer and date change.
  const fillDueDate = (customer: string, date: string) => {
    const following = termDueDate(catalog, customer, date);
    if (following !== undefined) {
      // shouldDirty, here and below: a value filled in counts when telling whether the form
      // differs from what is saved, also when it is filled back to what it was.
      setValue('due_date', following, { shouldDirty: true, shouldValidate: true });
    }
  };
  const term = catalog.customers.get(customerId)?.payment_term;
  const following = termDueDate(catalog, customerId, invoiceDate);
  const dueNote =
    term === undefined || following === undefined
      ? undefined
      : dueDate === following
        ? {
            text: (
              <Typography.Text type="secondary">{text.dueFollowsTerm(term.name)}</Typography.Text>
            ),
          }
        : {
            text: <Typography.Text>{text.dueDiffersFromTerm(term.name)}</Typography.Text>,
            action: (
              <Button
                type="link"
                size="small"
                onClick={() => {
                  setWritten(false);
                  fillDueDate(customerId, invoiceDate);
                  // The button goes with the difference it ends.
                  setFocus('due_date');
                }}
              >
                {text.useTerm}
              </Button>
            ),
          };
  return (
    <HeaderFields>
      <Col span={12}>
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="customer_id"
          label={text.customerLabel}
          id="sales-invoice-customer"
          required
          width="100%"
          offered={options.customers}
          onChosen={(customer) => {
            if (!written) {
              fillDueDate(customer, getValues('invoice_date'));
            }
          }}
        />
      </Col>
      <Col span={6}>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="invoice_date"
          label={text.invoiceDateLabel}
          id="sales-invoice-date"
          required
          onChanged={(date) => {
            if (!written) {
              fillDueDate(getValues('customer_id'), date);
            }
          }}
        />
      </Col>
      <Col span={6}>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="due_date"
          label={text.dueDateLabel}
          id="sales-invoice-due-date"
          required
          note={dueNote}
          onChanged={(date) => {
            // Left empty, or written as the Termin pembayaran says, it follows it again.
            const byTerm = termDueDate(
              catalog,
              getValues('customer_id'),
              getValues('invoice_date'),
            );
            setWritten(date !== '' && date !== byTerm);
          }}
        />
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
    </HeaderFields>
  );
}

/** The Termin pembayaran of the Customer chosen, beside the fields. */
function InvoiceAside({ form, options, saved }: PartProps) {
  const catalog = useCatalog(options, saved);
  const customerId = useWatch({ control: form.control, name: 'customer_id' });
  return (
    <PaymentTermPanel
      customer={catalog.customers.get(customerId)}
      missing={customerId === '' ? text.termNoCustomer : text.termInactiveCustomer}
    />
  );
}

type LineCellProps = DocumentLineProps<SalesInvoice, SalesInvoiceFormOptions, SalesInvoiceValues>;

function ItemCell({ form, options, saved, idPrefix, index }: LineCellProps) {
  const { control, setValue } = form;
  const catalog = useCatalog(options, saved);
  return (
    <RefSelect
      control={control}
      idPrefix={idPrefix}
      name={linePath(index, 'item_id')}
      label={text.itemLabel}
      line={index + 1}
      required
      width="100%"
      shows="name"
      offered={options.items}
      onChosen={(itemId) => {
        // A chosen Item fills the line as it sells: its name and Kode Pajak.
        const item = catalog.items.get(itemId);
        if (item !== undefined) {
          setValue(linePath(index, 'description'), item.name, {
            shouldDirty: true,
            shouldValidate: true,
          });
          setValue(linePath(index, 'tax_code_id'), item.defaultTaxCodeId ?? '', {
            shouldDirty: true,
          });
        }
      }}
    />
  );
}

function DescriptionCell({ form, idPrefix, index }: LineCellProps) {
  return (
    <LineText
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, 'description')}
      label={text.descriptionLabel}
      line={index + 1}
      required
      width="100%"
    />
  );
}

function QuantityCell({ form, idPrefix, index }: LineCellProps) {
  return (
    <NumberInput
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, 'quantity')}
      label={text.quantityLabel}
      line={index + 1}
      required
      width="100%"
      format={formatQuantity}
    />
  );
}

/** The unit the chosen Item sells in; saving copies it onto the line. */
function UnitCell({ form, options, saved, index }: LineCellProps) {
  const catalog = useCatalog(options, saved);
  const itemId = useWatch({ control: form.control, name: linePath(index, 'item_id') });
  return (
    <output aria-label={inLine(text.unitLabel, index + 1)}>
      {catalog.items.get(itemId)?.unit ?? ''}
    </output>
  );
}

function PriceCell({ form, currency, idPrefix, index }: LineCellProps) {
  return (
    <NumberInput
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, 'unit_price')}
      label={text.unitPriceLabel}
      line={index + 1}
      required
      width="100%"
      format={(price) => formatAmount(price, currency.minor_unit)}
    />
  );
}

function TaxCodeCell({ form, options, idPrefix, index }: LineCellProps) {
  return (
    <RefSelect
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, 'tax_code_id')}
      label={text.taxCodeLabel}
      line={index + 1}
      placeholder={text.noTax}
      width="100%"
      shows="code"
      offered={options.tax_codes}
      clearable
    />
  );
}

function CostCenterCell({ form, options, idPrefix, index }: LineCellProps) {
  return (
    <RefSelect
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, 'cost_center_id')}
      label={text.costCenterLabel}
      line={index + 1}
      width="100%"
      shows="code"
      offered={options.cost_centers}
      clearable
    />
  );
}

/** Jumlah of one line, recomputed as the User types. */
function AmountCell({ form, options, saved, currency, index }: LineCellProps) {
  const catalog = useCatalog(options, saved);
  const line = useWatch({ control: form.control, name: lineAt(index) });
  const preview = previewOf(line, catalog, currency.minor_unit);
  return (
    <output aria-label={inLine(text.amountLabel, index + 1)}>
      {preview !== null && <Amount shown={formatAmount(preview.amount, currency.minor_unit)} />}
    </output>
  );
}

const lineColumns: readonly LineColumn<LineCellProps>[] = [
  { key: 'item', title: text.itemLabel, required: true, holdsName: true, Cell: ItemCell },
  { key: 'description', title: text.descriptionLabel, required: true, Cell: DescriptionCell },
  {
    key: 'quantity',
    title: text.quantityLabel,
    required: true,
    align: 'end',
    width: 'var(--ant-quantity-column-width)',
    Cell: QuantityCell,
  },
  {
    key: 'unit',
    title: text.unitLabel,
    muted: true,
    width: 'var(--ant-unit-column-width)',
    Cell: UnitCell,
  },
  {
    key: 'price',
    title: text.unitPriceLabel,
    required: true,
    align: 'end',
    width: 'var(--ant-amount-column-width)',
    Cell: PriceCell,
  },
  {
    key: 'tax-code',
    title: text.taxCodeLabel,
    width: 'var(--ant-code-column-width)',
    Cell: TaxCodeCell,
  },
  {
    key: 'cost-center',
    title: text.costCenterLabel,
    width: 'var(--ant-code-column-width)',
    Cell: CostCenterCell,
  },
  {
    key: 'amount',
    title: text.amountLabel,
    align: 'end',
    width: 'var(--ant-amount-column-width)',
    Cell: AmountCell,
  },
];

/** The lines of the form as the server will work them out, recomputed as the User types. */
function usePreview(control: Control<SalesInvoiceValues>, catalog: Catalog, minorUnit: number) {
  const lines = useWatch({ control, name: 'lines' });
  return documentTotals(lines.map((line) => previewOf(line, catalog, minorUnit)));
}

function previewOf(line: SalesInvoiceLineValues, catalog: Catalog, minorUnit: number) {
  return previewLine(
    line.quantity,
    line.unit_price,
    catalog.rules.get(line.tax_code_id) ?? null,
    minorUnit,
  );
}

function InvoiceTotals({ form, options, saved, currency }: PartProps) {
  const catalog = useCatalog(options, saved);
  const customerId = useWatch({ control: form.control, name: 'customer_id' });
  const totals = usePreview(form.control, catalog, currency.minor_unit);
  const rows = [
    { id: 'sales-invoice-subtotal', label: text.subtotalLabel, amount: totals.subtotal },
    { id: 'sales-invoice-total-dpp', label: text.totalDppLabel, amount: totals.totalDpp },
    { id: 'sales-invoice-total-ppn', label: text.totalPpnLabel, amount: totals.totalPpn },
  ];
  const withholding = catalog.withholders.has(customerId)
    ? [{ ...estimatedPph23Caption, amount: totals.estimatedPph23 }]
    : [];
  return (
    <DocumentTotals rows={[...rows, ...withholding]} minorUnit={currency.minor_unit}>
      {withholding.length > 0 && (
        <Typography.Text type="secondary">{text.estimatedPph23Help}</Typography.Text>
      )}
      <Typography.Text type="secondary">{text.previewHelp}</Typography.Text>
    </DocumentTotals>
  );
}

/** The invoice's Total, in the bar; the saved invoice shows the server's own number. */
function InvoiceTotal({ form, options, saved, currency }: PartProps) {
  const totals = usePreview(form.control, useCatalog(options, saved), currency.minor_unit);
  return (
    <TotalFigure
      id="sales-invoice-total"
      label={text.totalLabel}
      amount={totals.total}
      minorUnit={currency.minor_unit}
    />
  );
}

const salesInvoiceForm: DocumentFormDeclaration<
  SalesInvoice,
  SalesInvoiceFormOptions,
  SalesInvoiceValues,
  SalesInvoiceInput
> = {
  document: salesInvoices,
  text,
  idPrefix: 'sales-invoice',
  fetchOptions: salesInvoiceFormApi.fetchOptions,
  create: salesInvoiceFormApi.create,
  update: salesInvoiceFormApi.update,
  resolver: () => zodResolver(salesInvoiceSchema),
  defaults: (invoice, day) =>
    invoice === undefined ? newSalesInvoiceValues(day) : salesInvoiceValues(invoice),
  fields: salesInvoiceFields,
  toInput: salesInvoiceInput,
  emptyLine,
  held: (invoice) => [
    invoice.customer,
    ...invoice.lines.flatMap((line) => [line.item, line.tax_code, line.cost_center]),
  ],
  Header: InvoiceHeader,
  framed: { columns: lineColumns, Aside: InvoiceAside, Total: InvoiceTotal },
  Totals: InvoiceTotals,
};

/** Above a copied invoice: where it comes from, and what was changed or left empty on the way. */
function CopyNotice({
  source,
  options,
}: {
  source: SalesInvoice;
  options: SalesInvoiceFormOptions;
}) {
  const { token } = theme.useToken();
  // Of the day the form was filled: it stands for what the fields started with.
  const [{ changes, emptied }] = useState(() => salesInvoiceCopy(source, options, today()));
  const title = text.copiedFrom(source.number ?? source.draft_code);
  return (
    <section aria-label={title}>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: token.marginMD }}
        title={title}
        description={
          <>
            {changes.map((change) => (
              <div key={change}>{change}</div>
            ))}
            {emptied.length > 0 && (
              <>
                <div>{text.copiedEmptied}</div>
                <ul>
                  {emptied.map((what) => (
                    <li key={what}>{what}</li>
                  ))}
                </ul>
              </>
            )}
            <div>{text.copiedUnsaved}</div>
          </>
        }
      />
    </section>
  );
}

/**
 * The form of a Faktur Penjualan copied from another. It waits for that invoice and the choices as
 * read after this page opened, as the form reads its values only once.
 */
function NewSalesInvoiceCopy({ sourceId }: { sourceId: string }) {
  const source = useSourceDocument(salesInvoices, sourceId);
  const options = useDocumentFormOptions(salesInvoices, salesInvoiceFormApi.fetchOptions);
  const sourceError = useLoadFailure(source);
  if (source.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const invoice = source.data;
  if (invoice === undefined && sourceError !== null) {
    const failure = documentFailure(sourceError, source, {
      notFound: text.sourceNotFound,
      loadFailed: text.sourceLoadFailed,
    });
    return (
      <Unavailable
        title={text.newTitle}
        framed
        message={failure.message}
        retry={failure.retry}
        back={{ to: salesInvoices.routes.list.to }}
        backLabel={cycleText(salesInvoices).backToList}
      />
    );
  }
  if (invoice === undefined || !source.isFetchedAfterMount || !options.isFetchedAfterMount) {
    return <Loading title={text.newTitle} framed />;
  }
  return (
    <DocumentFormPage
      form={{
        ...salesInvoiceForm,
        defaults: (_, day, choices) => salesInvoiceCopy(invoice, choices, day).values,
        filled: {
          notice: options.data !== undefined && (
            <CopyNotice source={invoice} options={options.data} />
          ),
        },
      }}
    />
  );
}

export function NewSalesInvoicePage() {
  const { copy_of } = newRoute.useSearch();
  return copy_of === undefined ? (
    <DocumentFormPage form={salesInvoiceForm} />
  ) : (
    // DocumentFormPage asks the same, but only after NewSalesInvoiceCopy has read the invoice.
    <RequirePermission permission={documentPermission(salesInvoices, 'create')}>
      <NewSalesInvoiceCopy key={copy_of} sourceId={copy_of} />
    </RequirePermission>
  );
}

export function EditSalesInvoicePage() {
  const { salesInvoiceId } = editRoute.useParams();
  return <DocumentFormPage form={salesInvoiceForm} id={salesInvoiceId} />;
}
