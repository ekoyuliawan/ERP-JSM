import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Col, Row, Typography, theme } from 'antd';
import { useMemo } from 'react';
import { type Control, useWatch } from 'react-hook-form';

import { Amount } from '../components/Amount';
import { DateField, LineText, NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import type { LineColumn } from '../components/LineGrid';
import { TextField } from '../components/TextField';
import { salesInvoiceFormApi } from '../hooks/useSalesInvoices';
import type { SalesInvoice, SalesInvoiceFormOptions, SalesInvoiceInput } from '../lib/api/client';
import { addDays, isDate } from '../lib/dates';
import { lineAt, linePath } from '../lib/documentForm';
import { type TaxRule, documentTotals, previewLine, taxRuleOf } from '../lib/lineTax';
import { messages } from '../lib/messages';
import { formatAmount, formatQuantity } from '../lib/money';
import {
  type SalesInvoiceLineValues,
  type SalesInvoiceValues,
  emptyLine,
  estimatedPph23Caption,
  newSalesInvoiceValues,
  salesInvoiceFields,
  salesInvoiceInput,
  salesInvoiceSchema,
  salesInvoiceValues,
} from '../lib/salesInvoiceForm';
import { salesInvoices } from '../lib/sourceDocuments';

const text = messages.salesInvoices;
const { inLine } = messages.documentForm;
const editRoute = getRouteApi('/shell/sales/invoices/$salesInvoiceId/edit');

type PartProps = DocumentPartProps<SalesInvoice, SalesInvoiceFormOptions, SalesInvoiceValues>;

/** What the form knows of the choices, for looking one up by id. */
interface Catalog {
  /** Days from invoice date to due date, per Customer on offer. */
  termOf: Map<string, number>;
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
    termOf: new Map(options.customers.map((c) => [c.id, c.payment_term.net_days])),
    items,
    rules: new Map(options.tax_codes.map((t) => [t.id, taxRuleOf(t)])),
    withholders: new Set(options.customers.filter((c) => c.withholds_pph23).map((c) => c.id)),
  };
}

/** The catalog of the form's choices, built once for them rather than on every line. */
function useCatalog(options: SalesInvoiceFormOptions, saved: SalesInvoice | undefined) {
  return useMemo(() => catalogOf(options, saved), [options, saved]);
}

function InvoiceHeader({ form, options, saved, idPrefix }: PartProps) {
  const { token } = theme.useToken();
  const { control, setValue, getValues } = form;
  const catalog = useCatalog(options, saved);
  // The due date follows the Customer's Termin pembayaran from the invoice date, as both change.
  const fillDueDate = (customerId: string, invoiceDate: string) => {
    const term = catalog.termOf.get(customerId);
    if (term !== undefined && isDate(invoiceDate)) {
      // shouldDirty, here and below: a value filled in counts when telling whether the form
      // differs from what is saved, also when it is filled back to what it was.
      setValue('due_date', addDays(invoiceDate, term), {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
  };
  return (
    <Row gutter={[token.marginLG, token.marginXS]}>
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
          onChosen={(customerId) => {
            fillDueDate(customerId, getValues('invoice_date'));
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
          onChanged={(invoiceDate) => {
            fillDueDate(getValues('customer_id'), invoiceDate);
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
    </Row>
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
  grid: { columns: lineColumns, Total: InvoiceTotal },
  Totals: InvoiceTotals,
};

export function NewSalesInvoicePage() {
  return <DocumentFormPage form={salesInvoiceForm} />;
}

export function EditSalesInvoicePage() {
  const { salesInvoiceId } = editRoute.useParams();
  return <DocumentFormPage form={salesInvoiceForm} id={salesInvoiceId} />;
}
