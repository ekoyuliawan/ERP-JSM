import { zodResolver } from '@hookform/resolvers/zod';
import { Link, getRouteApi, useNavigate } from '@tanstack/react-router';
import { Button, Card, Flex, Form, Input, Select, Spin, Typography, theme } from 'antd';
import { useState, type ReactNode } from 'react';
import {
  type Control,
  Controller,
  type FieldPath,
  useFieldArray,
  useForm,
  useWatch,
} from 'react-hook-form';

import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { SalesInvoiceUnavailable } from '../components/SalesInvoiceUnavailable';
import { SaveErrors } from '../components/SaveErrors';
import { TextField } from '../components/TextField';
import {
  useCreateSalesInvoice,
  useSalesInvoice,
  useSalesInvoiceFormOptions,
  useUpdateSalesInvoice,
} from '../hooks/useSalesInvoices';
import type { SalesInvoice, SalesInvoiceFormOptions } from '../lib/api/client';
import { NotFoundError, PermissionDeniedError } from '../lib/api/errors';
import { addDays } from '../lib/dates';
import { type TaxRule, invoiceTotals, linePreview } from '../lib/invoiceTotals';
import { today } from '../lib/manualJournalForm';
import { messages } from '../lib/messages';
import { formatAmount, parseAmount } from '../lib/money';
import {
  type SalesInvoiceLineValues,
  type SalesInvoiceValues,
  emptyLine,
  formatQuantity,
  lineAt,
  linePath,
  newSalesInvoiceValues,
  salesInvoiceFields,
  salesInvoiceInput,
  salesInvoiceSchema,
  salesInvoiceValues,
} from '../lib/salesInvoiceForm';
import { placeServerErrors } from '../lib/serverErrors';

const text = messages.salesInvoices;
const editRoute = getRouteApi('/shell/sales/invoices/$salesInvoiceId/edit');

export function NewSalesInvoicePage() {
  return (
    <RequirePermission permission="sales_invoice.create">
      <NewSalesInvoiceContent />
    </RequirePermission>
  );
}

function NewSalesInvoiceContent() {
  const options = useSalesInvoiceFormOptions();
  if (options.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (options.isError) {
    return <SalesInvoiceUnavailable message={text.optionsFailed} />;
  }
  if (options.data === undefined) {
    return <Loading />;
  }
  return <SalesInvoiceForm options={options.data} />;
}

export function EditSalesInvoicePage() {
  return (
    <RequirePermission permission="sales_invoice.create">
      <EditSalesInvoiceContent />
    </RequirePermission>
  );
}

function EditSalesInvoiceContent() {
  const { salesInvoiceId } = editRoute.useParams();
  const invoice = useSalesInvoice(salesInvoiceId);
  const options = useSalesInvoiceFormOptions();

  if (
    invoice.error instanceof PermissionDeniedError ||
    options.error instanceof PermissionDeniedError
  ) {
    return <Forbidden />;
  }
  if (invoice.isError) {
    return (
      <SalesInvoiceUnavailable
        message={invoice.error instanceof NotFoundError ? text.notFound : text.loadFailed}
      />
    );
  }
  if (options.isError) {
    return <SalesInvoiceUnavailable message={text.optionsFailed} />;
  }
  if (invoice.data === undefined || options.data === undefined) {
    return <Loading />;
  }
  if (invoice.data.status !== 'DRAFT') {
    return <SalesInvoiceUnavailable message={text.notDraft} />;
  }
  // Keyed by id only: a reload after a conflict must not wipe what the User typed.
  return <SalesInvoiceForm key={invoice.data.id} options={options.data} invoice={invoice.data} />;
}

function Loading() {
  return (
    <Flex justify="center">
      <Spin />
    </Flex>
  );
}

interface Ref {
  id: string;
  code: string;
  name: string;
}

/**
 * The choices for a field: what may be chosen now, plus the ref the invoice already holds when
 * that is no longer offered (since deactivated), so an edit shows it without letting another
 * line pick it.
 */
function choices(offered: readonly Ref[], held: Map<string, Ref>, value: string) {
  const kept = held.get(value);
  const refs =
    kept === undefined || offered.some(({ id }) => id === value) ? offered : [...offered, kept];
  return refs.map(({ id, code, name }) => ({ value: id, label: text.refLabel(code, name) }));
}

function heldRefs(refs: (Ref | undefined)[]): Map<string, Ref> {
  return new Map(refs.flatMap((ref) => (ref === undefined ? [] : [[ref.id, ref]])));
}

/** What the form knows of the choices, for looking one up by id. */
interface Catalog {
  /** Days from invoice date to due date, per Customer on offer. */
  termOf: Map<string, number>;
  items: Map<string, { name: string; unit: string; defaultTaxCodeId?: string }>;
  rules: Map<string, TaxRule>;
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
    termOf: new Map(options.customers.map((c) => [c.id, c.payment_term_days])),
    items,
    rules: new Map(
      options.tax_codes.map((t) => [
        t.id,
        { dppNumerator: t.dpp_numerator, dppDenominator: t.dpp_denominator, ppnRate: t.ppn_rate },
      ]),
    ),
  };
}

interface SalesInvoiceFormProps {
  options: SalesInvoiceFormOptions;
  /** The draft being edited; a new draft when left out. */
  invoice?: SalesInvoice;
}

function SalesInvoiceForm({ options, invoice }: SalesInvoiceFormProps) {
  const { token } = theme.useToken();
  const navigate = useNavigate();
  const create = useCreateSalesInvoice();
  const update = useUpdateSalesInvoice();
  // The invoice as this form last saved it: the draft opened for editing, or the one its first
  // save created, so saving again updates it. Its version is the one this edit started from,
  // so a change saved by someone else meanwhile is reported as a conflict, not overwritten.
  const [saved, setSaved] = useState(
    invoice === undefined ? undefined : { id: invoice.id, version: invoice.version },
  );
  const save = saved === undefined ? create : update;
  const currency = invoice?.currency ?? options.currency;
  const catalog = catalogOf(options, invoice);
  const { control, handleSubmit, setError, setValue, getValues } = useForm<SalesInvoiceValues>({
    resolver: zodResolver(salesInvoiceSchema),
    mode: 'onTouched',
    defaultValues:
      invoice === undefined ? newSalesInvoiceValues(today()) : salesInvoiceValues(invoice),
  });
  const lines = useFieldArray({ control, name: 'lines' });
  const heldCustomers = heldRefs(invoice === undefined ? [] : [invoice.customer]);
  const heldItems = heldRefs(invoice?.lines.map((line) => line.item) ?? []);
  const heldTaxCodes = heldRefs(invoice?.lines.map((line) => line.tax_code) ?? []);
  const heldCostCenters = heldRefs(invoice?.lines.map((line) => line.cost_center) ?? []);
  const title = invoice === undefined ? text.newTitle : text.editTitle(invoice.draft_code);
  const fields = salesInvoiceFields(lines.fields.length);

  // The due date follows the Customer's Termin pembayaran from the invoice date, as both change.
  const fillDueDate = (customerId: string, invoiceDate: string) => {
    const term = catalog.termOf.get(customerId);
    if (term !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(invoiceDate)) {
      setValue('due_date', addDays(invoiceDate, term), { shouldValidate: true });
    }
  };

  const persist = handleSubmit(async (values) => {
    const body = salesInvoiceInput(values);
    try {
      const current =
        saved === undefined
          ? await create.mutateAsync(body)
          : await update.mutateAsync({ ...saved, body });
      setSaved({ id: current.id, version: current.version });
      await navigate({
        to: '/sales/invoices/$salesInvoiceId',
        params: { salesInvoiceId: current.id },
      });
    } catch (error) {
      placeServerErrors(error, fields, setError);
    }
  });

  return (
    <Card title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{title}</h1>}>
      <SaveErrors
        error={save.error}
        fields={fields}
        conflictMessage={text.conflict}
        failedMessage={text.saveFailed}
      />
      <Form layout="vertical" aria-label={title} onFinish={() => void persist()} noValidate>
        <Flex gap={token.marginMD} wrap>
          <FormField
            control={control}
            name="customer_id"
            label={text.customerLabel}
            id="sales-invoice-customer"
          >
            {(field, describedBy) => (
              <Select
                id="sales-invoice-customer"
                aria-label={text.customerLabel}
                placeholder={text.customerLabel}
                style={{ width: 320 }}
                showSearch={{ optionFilterProp: 'label' }}
                options={choices(options.customers, heldCustomers, field.value)}
                value={field.value === '' ? undefined : field.value}
                onChange={(value?: string) => {
                  field.onChange(value ?? '');
                  fillDueDate(value ?? '', getValues('invoice_date'));
                }}
                onBlur={field.onBlur}
                {...describedBy}
              />
            )}
          </FormField>
          <FormField
            control={control}
            name="invoice_date"
            label={text.invoiceDateLabel}
            id="sales-invoice-date"
          >
            {(field, describedBy) => (
              <Input
                id="sales-invoice-date"
                type="date"
                value={field.value}
                onChange={(event) => {
                  field.onChange(event);
                  fillDueDate(getValues('customer_id'), event.target.value);
                }}
                onBlur={field.onBlur}
                {...describedBy}
              />
            )}
          </FormField>
          <FormField
            control={control}
            name="due_date"
            label={text.dueDateLabel}
            id="sales-invoice-due-date"
          >
            {(field, describedBy) => (
              <Input
                id="sales-invoice-due-date"
                type="date"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                {...describedBy}
              />
            )}
          </FormField>
          <Flex vertical flex={1}>
            <TextField
              control={control}
              idPrefix="sales-invoice"
              name="customer_reference"
              label={text.customerReferenceLabel}
            />
          </Flex>
        </Flex>
        <TextField
          control={control}
          idPrefix="sales-invoice"
          name="notes"
          label={text.notesLabel}
          multiline
        />
        <h2 style={{ fontSize: token.fontSizeHeading5 }}>{text.linesTitle}</h2>
        {lines.fields.map((line, index) => {
          const no = index + 1;
          return (
            <Flex
              key={line.id}
              gap={token.marginSM}
              align="start"
              wrap
              style={{
                borderBottom: `1px solid ${token.colorBorderSecondary}`,
                marginBottom: token.marginSM,
              }}
            >
              <span style={{ lineHeight: `${String(token.controlHeight)}px`, minWidth: 24 }}>
                {no}.
              </span>
              <FormField control={control} name={linePath(index, 'item_id')}>
                {(field, describedBy) => (
                  <Select
                    aria-label={text.inLine(text.itemLabel, no)}
                    placeholder={text.itemLabel}
                    style={{ width: 240 }}
                    showSearch={{ optionFilterProp: 'label' }}
                    options={choices(options.items, heldItems, field.value)}
                    value={field.value === '' ? undefined : field.value}
                    onChange={(value?: string) => {
                      field.onChange(value ?? '');
                      // A chosen Item fills the line as it sells: its name and Kode Pajak.
                      const item = catalog.items.get(value ?? '');
                      if (item !== undefined) {
                        setValue(linePath(index, 'description'), item.name, {
                          shouldValidate: true,
                        });
                        setValue(linePath(index, 'tax_code_id'), item.defaultTaxCodeId ?? '');
                      }
                    }}
                    onBlur={field.onBlur}
                    {...describedBy}
                  />
                )}
              </FormField>
              <FormField control={control} name={linePath(index, 'description')}>
                {(field, describedBy) => (
                  <Input
                    aria-label={text.inLine(text.descriptionLabel, no)}
                    placeholder={text.descriptionLabel}
                    style={{ width: 240 }}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    {...describedBy}
                  />
                )}
              </FormField>
              <FormField control={control} name={linePath(index, 'quantity')}>
                {(field, describedBy) => (
                  <Input
                    aria-label={text.inLine(text.quantityLabel, no)}
                    placeholder={text.quantityLabel}
                    style={{ width: 100, textAlign: 'right' }}
                    inputMode="decimal"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={() => {
                      const quantity = parseAmount(field.value);
                      if (quantity !== null) {
                        field.onChange(formatQuantity(quantity));
                      }
                      field.onBlur();
                    }}
                    {...describedBy}
                  />
                )}
              </FormField>
              <LineUnit control={control} index={index} catalog={catalog} />
              <FormField control={control} name={linePath(index, 'unit_price')}>
                {(field, describedBy) => (
                  <Input
                    aria-label={text.inLine(text.unitPriceLabel, no)}
                    placeholder={text.unitPriceLabel}
                    style={{ width: 160, textAlign: 'right' }}
                    inputMode="decimal"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={() => {
                      // Shown back in id-ID form once typed, e.g. "1500000,5" → "1.500.000,50".
                      const price = parseAmount(field.value);
                      if (price !== null) {
                        field.onChange(formatAmount(price, currency.minor_unit));
                      }
                      field.onBlur();
                    }}
                    {...describedBy}
                  />
                )}
              </FormField>
              <FormField control={control} name={linePath(index, 'tax_code_id')}>
                {(field, describedBy) => (
                  <Select
                    aria-label={text.inLine(text.taxCodeLabel, no)}
                    placeholder={text.noTax}
                    style={{ width: 180 }}
                    allowClear
                    options={choices(options.tax_codes, heldTaxCodes, field.value)}
                    value={field.value === '' ? undefined : field.value}
                    onChange={(value?: string) => {
                      field.onChange(value ?? '');
                    }}
                    {...describedBy}
                  />
                )}
              </FormField>
              <FormField control={control} name={linePath(index, 'cost_center_id')}>
                {(field, describedBy) => (
                  <Select
                    aria-label={text.inLine(text.costCenterLabel, no)}
                    placeholder={text.costCenterLabel}
                    style={{ width: 200 }}
                    allowClear
                    showSearch={{ optionFilterProp: 'label' }}
                    options={choices(options.cost_centers, heldCostCenters, field.value)}
                    value={field.value === '' ? undefined : field.value}
                    onChange={(value?: string) => {
                      field.onChange(value ?? '');
                    }}
                    {...describedBy}
                  />
                )}
              </FormField>
              <LineAmount
                control={control}
                index={index}
                catalog={catalog}
                minorUnit={currency.minor_unit}
              />
              <Button
                aria-label={text.removeLine(no)}
                onClick={() => {
                  lines.remove(index);
                }}
              >
                ✕
              </Button>
            </Flex>
          );
        })}
        <Button
          style={{ marginBottom: token.marginMD }}
          onClick={() => {
            lines.append(emptyLine());
          }}
        >
          {text.addLine}
        </Button>
        <PreviewTotals control={control} catalog={catalog} minorUnit={currency.minor_unit} />
        <Flex justify="end" gap={token.marginSM}>
          {invoice === undefined ? (
            <Link to="/sales/invoices">{text.cancel}</Link>
          ) : (
            <Link to="/sales/invoices/$salesInvoiceId" params={{ salesInvoiceId: invoice.id }}>
              {text.cancel}
            </Link>
          )}
          <Button type="primary" htmlType="submit" loading={save.isPending}>
            {text.save}
          </Button>
        </Flex>
      </Form>
    </Card>
  );
}

interface BoundField<Name extends FieldPath<SalesInvoiceValues>> {
  name: Name;
  value: string;
  /** Takes an input change event or the new value, as react-hook-form does. */
  onChange: (eventOrValue: unknown) => void;
  onBlur: () => void;
}

interface FormFieldProps<Name extends FieldPath<SalesInvoiceValues>> {
  control: Control<SalesInvoiceValues>;
  name: Name;
  label?: string;
  id?: string;
  children: (
    field: BoundField<Name>,
    describedBy: { 'aria-invalid': boolean; 'aria-describedby'?: string },
  ) => ReactNode;
}

/**
 * A form field whose error (local or from the server) is linked to its input with
 * aria-describedby, as TextField does for plain text.
 */
function FormField<Name extends FieldPath<SalesInvoiceValues>>({
  control,
  name,
  label,
  id,
  children,
}: FormFieldProps<Name>) {
  const helpId = `sales-invoice-${name.replaceAll('.', '-')}-help`;
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const help = fieldState.error?.message;
        const value = typeof field.value === 'string' ? field.value : '';
        return (
          <Form.Item
            {...(label === undefined ? {} : { label })}
            {...(id === undefined ? {} : { htmlFor: id })}
            validateStatus={help === undefined ? '' : 'error'}
            help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
          >
            {children(
              { name, value, onChange: field.onChange, onBlur: field.onBlur },
              help === undefined
                ? { 'aria-invalid': false }
                : { 'aria-invalid': true, 'aria-describedby': helpId },
            )}
          </Form.Item>
        );
      }}
    />
  );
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
      aria-label={text.inLine(text.unitLabel, index + 1)}
      style={{ lineHeight: `${String(token.controlHeight)}px`, minWidth: 64 }}
    >
      {catalog.items.get(itemId)?.unit ?? ''}
    </output>
  );
}

function previewOf(line: SalesInvoiceLineValues, catalog: Catalog, minorUnit: number) {
  return linePreview(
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
      aria-label={text.inLine(text.amountLabel, index + 1)}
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
 * Subtotal, Total DPP, Total PPN and Total worked out as the server will (lib/invoiceTotals);
 * the saved invoice shows the server's own numbers.
 */
function PreviewTotals({ control, catalog, minorUnit }: PreviewTotalsProps) {
  const { token } = theme.useToken();
  const lines = useWatch({ control, name: 'lines' });
  const totals = invoiceTotals(lines.map((line) => previewOf(line, catalog, minorUnit)));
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
      <Typography.Text type="secondary">{text.previewHelp}</Typography.Text>
    </Flex>
  );
}
