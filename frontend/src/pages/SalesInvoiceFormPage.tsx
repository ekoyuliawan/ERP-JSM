import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Flex, Typography, theme } from 'antd';
import { useMemo } from 'react';
import { type Control, useWatch } from 'react-hook-form';

import { EstimatedPph23 } from '../components/EstimatedPph23';
import { DateField, LineText, NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { TextField } from '../components/TextField';
import { salesInvoiceFormApi } from '../hooks/useSalesInvoices';
import type { SalesInvoice, SalesInvoiceFormOptions, SalesInvoiceInput } from '../lib/api/client';
import { addDays } from '../lib/dates';
import { lineAt, linePath } from '../lib/documentForm';
import { type TaxRule, documentTotals, previewLine } from '../lib/lineTax';
import { messages } from '../lib/messages';
import { formatAmount, formatQuantity } from '../lib/money';
import {
  type SalesInvoiceLineValues,
  type SalesInvoiceValues,
  emptyLine,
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
    rules: new Map(
      options.tax_codes.map((t) => [
        t.id,
        {
          dppNumerator: t.dpp_numerator,
          dppDenominator: t.dpp_denominator,
          ppnRate: t.ppn_rate,
          pph23Rate: t.pph23_rate,
        },
      ]),
    ),
    withholders: new Set(options.customers.filter((c) => c.withholds_pph23).map((c) => c.id)),
  };
}

/** The catalog of the form's choices, built once for them rather than on every line. */
function useCatalog(options: SalesInvoiceFormOptions, current: SalesInvoice | undefined) {
  return useMemo(() => catalogOf(options, current), [options, current]);
}

function InvoiceHeader({ form, options, current, idPrefix }: PartProps) {
  const { token } = theme.useToken();
  const { control, setValue, getValues } = form;
  const catalog = useCatalog(options, current);
  // The due date follows the Customer's Termin pembayaran from the invoice date, as both change.
  const fillDueDate = (customerId: string, invoiceDate: string) => {
    const term = catalog.termOf.get(customerId);
    if (term !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(invoiceDate)) {
      setValue('due_date', addDays(invoiceDate, term), { shouldValidate: true });
    }
  };
  return (
    <>
      <Flex gap={token.marginMD} wrap>
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="customer_id"
          label={text.customerLabel}
          id="sales-invoice-customer"
          width={320}
          offered={options.customers}
          onChosen={(customerId) => {
            fillDueDate(customerId, getValues('invoice_date'));
          }}
        />
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="invoice_date"
          label={text.invoiceDateLabel}
          id="sales-invoice-date"
          onChanged={(invoiceDate) => {
            fillDueDate(getValues('customer_id'), invoiceDate);
          }}
        />
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="due_date"
          label={text.dueDateLabel}
          id="sales-invoice-due-date"
        />
        <Flex vertical flex={1}>
          <TextField
            control={control}
            idPrefix={idPrefix}
            name="customer_reference"
            label={text.customerReferenceLabel}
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

function InvoiceLine({
  form,
  options,
  current,
  currency,
  idPrefix,
  index,
}: DocumentLineProps<SalesInvoice, SalesInvoiceFormOptions, SalesInvoiceValues>) {
  const no = index + 1;
  const { control, setValue } = form;
  const catalog = useCatalog(options, current);
  return (
    <>
      <RefSelect
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'item_id')}
        label={text.itemLabel}
        line={no}
        width={240}
        offered={options.items}
        onChosen={(itemId) => {
          // A chosen Item fills the line as it sells: its name and Kode Pajak.
          const item = catalog.items.get(itemId);
          if (item !== undefined) {
            setValue(linePath(index, 'description'), item.name, { shouldValidate: true });
            setValue(linePath(index, 'tax_code_id'), item.defaultTaxCodeId ?? '');
          }
        }}
      />
      <LineText
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'description')}
        label={text.descriptionLabel}
        line={no}
        width={240}
      />
      <NumberInput
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'quantity')}
        label={text.quantityLabel}
        line={no}
        width={100}
        format={formatQuantity}
      />
      <LineUnit control={control} index={index} catalog={catalog} />
      <NumberInput
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'unit_price')}
        label={text.unitPriceLabel}
        line={no}
        width={160}
        format={(price) => formatAmount(price, currency.minor_unit)}
      />
      <RefSelect
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'tax_code_id')}
        label={text.taxCodeLabel}
        line={no}
        placeholder={text.noTax}
        width={180}
        offered={options.tax_codes}
        clearable
      />
      <RefSelect
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'cost_center_id')}
        label={text.costCenterLabel}
        line={no}
        width={200}
        offered={options.cost_centers}
        clearable
      />
      <LineAmount
        control={control}
        index={index}
        catalog={catalog}
        minorUnit={currency.minor_unit}
      />
    </>
  );
}

function InvoiceTotals({ form, options, current, currency }: PartProps) {
  return (
    <PreviewTotals
      control={form.control}
      catalog={useCatalog(options, current)}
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
  Line: InvoiceLine,
  Totals: InvoiceTotals,
};

export function NewSalesInvoicePage() {
  return <DocumentFormPage form={salesInvoiceForm} />;
}

export function EditSalesInvoicePage() {
  const { salesInvoiceId } = editRoute.useParams();
  return <DocumentFormPage form={salesInvoiceForm} id={salesInvoiceId} />;
}

interface LineProps {
  control: Control<SalesInvoiceValues>;
  index: number;
  catalog: Catalog;
}

/** The unit the chosen Item sells in; saving copies it onto the line. */
function LineUnit({ control, index, catalog }: LineProps) {
  const { token } = theme.useToken();
  const itemId = useWatch({ control, name: linePath(index, 'item_id') });
  return (
    <output
      aria-label={inLine(text.unitLabel, index + 1)}
      style={{ lineHeight: `${String(token.controlHeight)}px`, minWidth: 64 }}
    >
      {catalog.items.get(itemId)?.unit ?? ''}
    </output>
  );
}

function previewOf(line: SalesInvoiceLineValues, catalog: Catalog, minorUnit: number) {
  return previewLine(
    line.quantity,
    line.unit_price,
    catalog.rules.get(line.tax_code_id) ?? null,
    minorUnit,
  );
}

interface LineAmountProps extends LineProps {
  minorUnit: number;
}

/** Jumlah of one line, recomputed as the User types. */
function LineAmount({ control, index, catalog, minorUnit }: LineAmountProps) {
  const { token } = theme.useToken();
  const line = useWatch({ control, name: lineAt(index) });
  const preview = previewOf(line, catalog, minorUnit);
  return (
    <output
      aria-label={inLine(text.amountLabel, index + 1)}
      style={{
        lineHeight: `${String(token.controlHeight)}px`,
        minWidth: 140,
        textAlign: 'right',
      }}
    >
      {preview === null ? '' : formatAmount(preview.amount, minorUnit)}
    </output>
  );
}

interface PreviewTotalsProps {
  control: Control<SalesInvoiceValues>;
  catalog: Catalog;
  minorUnit: number;
}

/**
 * Subtotal, Total DPP, Total PPN and Total worked out as the server will (lib/lineTax);
 * the saved invoice shows the server's own numbers.
 */
function PreviewTotals({ control, catalog, minorUnit }: PreviewTotalsProps) {
  const { token } = theme.useToken();
  const lines = useWatch({ control, name: 'lines' });
  const customerId = useWatch({ control, name: 'customer_id' });
  const totals = documentTotals(lines.map((line) => previewOf(line, catalog, minorUnit)));
  const rows = [
    { id: 'sales-invoice-subtotal', label: text.subtotalLabel, amount: totals.subtotal },
    { id: 'sales-invoice-total-dpp', label: text.totalDppLabel, amount: totals.totalDpp },
    { id: 'sales-invoice-total-ppn', label: text.totalPpnLabel, amount: totals.totalPpn },
    { id: 'sales-invoice-total', label: text.totalLabel, amount: totals.total },
  ];
  return (
    <Flex vertical align="end" gap={token.marginXXS} style={{ marginBottom: token.marginMD }}>
      {rows.map(({ id, label, amount }) => (
        <span key={id} style={{ whiteSpace: 'nowrap' }}>
          <span id={id}>{label}</span>:{' '}
          <output aria-labelledby={id}>{formatAmount(amount, minorUnit)}</output>
        </span>
      ))}
      {catalog.withholders.has(customerId) && (
        <EstimatedPph23 amount={totals.estimatedPph23} minorUnit={minorUnit} />
      )}
      <Typography.Text type="secondary">{text.previewHelp}</Typography.Text>
    </Flex>
  );
}
