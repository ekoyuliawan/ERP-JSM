import { getRouteApi } from '@tanstack/react-router';
import { Typography } from 'antd';
import { useMemo, useState } from 'react';
import { type Control, useWatch } from 'react-hook-form';

import { Amount } from '../components/Amount';
import { DateField, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { FilledDocumentForm } from '../components/FilledDocumentForm';
import { openedFor } from '../components/openedFor';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import { DueDateField } from '../components/DueDateField';
import { HeaderField, HeaderFields, HeaderPair } from '../components/HeaderFields';
import { CopyNotice } from '../components/CopyNotice';
import { ItemChoiceFooter, itemChoiceTable, LastPriceOffer } from '../components/LastPrices';
import { MonthRangeField } from '../components/MonthRangeField';
import { NotesField } from '../components/NotesField';
import { PaymentTermPanel } from '../components/PaymentTermPanel';
import { PpnCollectedChoice } from '../components/PpnCollectedChoice';
import { pricedLineColumns } from '../components/PricedLineColumns';
import { ReadValue } from '../components/ReadValue';
import { RequirePermission } from '../components/RequirePermission';
import { SalesInvoiceDeposits } from '../components/SalesInvoiceDeposits';
import { TextField } from '../components/TextField';
import { answeredSinceOpened } from '../hooks/useHasArrived';
import { useMe } from '../hooks/useAuth';
import { useLastFound } from '../hooks/useLastFound';
import {
  salesInvoiceFormApi,
  useLastPrices,
  useOpenCustomerDeposits,
} from '../hooks/useSalesInvoices';
import { useSourceDocument } from '../hooks/useSourceDocument';
import { useMediaQuery } from '../hooks/useMediaQuery';
import type {
  InvoiceCustomer,
  OpenCustomerDeposit,
  SalesInvoice,
  SalesInvoiceFormOptions,
  SalesInvoiceInput,
  Currency,
} from '../lib/api/client';
import { today } from '../lib/dates';
import { fillValue, isBlankLine, lineAt, linePath } from '../lib/documentForm';
import { lineNumbers } from '../lib/lineChecks';
import { type TaxRule, documentTotals, previewLine, taxRuleOf } from '../lib/lineTax';
import { messages } from '../lib/messages';
import {
  compareAmounts,
  formatAmount,
  isPositive,
  subtractAmounts,
  sumAmounts,
} from '../lib/money';
import { can } from '../lib/permissions';
import { chosenCustomerShare } from '../lib/salesInvoiceDeposits';
import {
  collectedStanding,
  depositsCollected,
  previewCollected,
  collectedDiffers,
} from '../lib/vatCollector';
import {
  type SalesInvoiceLineValues,
  type SalesInvoiceValues,
  emptyLine,
  estimatedPph23Caption,
  invoiceDueDate,
  newSalesInvoiceValues,
  salesInvoiceCopy,
  salesInvoiceFields,
  invoiceVatCollector,
  salesInvoiceInput,
  salesInvoiceSchema,
  salesInvoiceValues,
  isCompleteSalesLine,
  isIncompleteSalesLine,
} from '../lib/salesInvoiceForm';
import { documentPermission, salesInvoices } from '../lib/sourceDocuments';
import { windowQueries } from '../theme';

const text = messages.salesInvoices;
const shared = messages.documentForm;
const { inLine } = shared;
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
    (invoice?.lines ?? []).flatMap(({ item, unit }) =>
      item === undefined ? [] : [[item.id, { name: item.name, unit }] as const],
    ),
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

/** The catalog of the form's choices, built once for them rather than on every line. */
function useCatalog(options: SalesInvoiceFormOptions, saved: SalesInvoice | undefined) {
  return useMemo(() => catalogOf(options, saved), [options, saved]);
}

function InvoiceHeader({ form, options, saved, idPrefix }: PartProps) {
  const { control } = form;
  const catalog = useCatalog(options, saved);
  const [customerId, invoiceDate] = useWatch({ control, name: ['customer_id', 'invoice_date'] });
  const customer = catalog.customers.get(customerId);
  const due = invoiceDueDate(
    { customer_id: customerId, invoice_date: invoiceDate },
    customer,
    saved,
  );
  return (
    <HeaderFields>
      <HeaderField holds="party">
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="customer_id"
          label={text.customerLabel}
          id="sales-invoice-customer"
          required
          width="100%"
          nameOnceChosen
          offered={options.customers}
          onChosen={() => {
            // The deposits chosen are the old Pelanggan's, and so is the choice of who collects the PPN.
            form.setValue('deposits', [], { shouldDirty: true });
            form.setValue('ppn_collected_by_customer', null, { shouldDirty: true });
          }}
        />
      </HeaderField>
      <HeaderField>
        <DateField
          posts
          control={control}
          idPrefix={idPrefix}
          name="invoice_date"
          label={text.invoiceDateLabel}
          id="sales-invoice-date"
          required
        />
      </HeaderField>
      <HeaderField holds="read">
        <DueDateField id="sales-invoice-due-date" due={due} customer={customer} text={text} />
      </HeaderField>
      <HeaderField holds="number">
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="customer_reference"
          label={text.customerReferenceLabel}
        />
      </HeaderField>
      {/* Together, so Catatan never starts a row: its panel would lie over what is under it. */}
      <HeaderPair>
        <HeaderField holds="range">
          <MonthRangeField
            control={control}
            idPrefix={idPrefix}
            label={text.servicePeriodLabel}
            from={{
              name: 'service_period_from',
              label: text.servicePeriodFromLabel,
              placeholder: shared.rangeFrom,
            }}
            to={{
              name: 'service_period_to',
              label: text.servicePeriodToLabel,
              placeholder: shared.rangeTo,
            }}
          />
        </HeaderField>
        <NotesField control={control} idPrefix={idPrefix} name="notes" label={text.notesLabel} />
      </HeaderPair>
      <HeaderField holds="subject">
        <TextField control={control} idPrefix={idPrefix} name="subject" label={text.subjectLabel} />
      </HeaderField>
    </HeaderFields>
  );
}

/** The Termin pembayaran of the Customer chosen, and who pays the PPN, under the fields. */
function InvoiceAside(props: PartProps) {
  const { form, options, saved } = props;
  const catalog = useCatalog(options, saved);
  const customerId = useWatch({ control: form.control, name: 'customer_id' });
  const customer = catalog.customers.get(customerId);
  return (
    <>
      <PaymentTermPanel
        term={customer?.payment_term}
        text={text}
        note={customer?.billing_address}
        missing={customerId === '' ? text.termNoCustomer : text.termInactiveCustomer}
      />
      <CollectedChoice {...props} />
    </>
  );
}

function CollectedChoice({ form, options, saved, currency, idPrefix }: PartProps) {
  const totals = usePreview(form.control, useCatalog(options, saved), currency, saved);
  return (
    <PpnCollectedChoice
      control={form.control}
      name="ppn_collected_by_customer"
      idPrefix={idPrefix}
      preview={totals}
      text={text}
    />
  );
}

/** The Uang Muka under the lines, marked against who pays the PPN of this invoice. */
function InvoiceDeposits(props: PartProps) {
  const { form, options, saved, currency } = props;
  const totals = usePreview(form.control, useCatalog(options, saved), currency, saved);
  return (
    <SalesInvoiceDeposits {...props} collected={totals.hasPpn ? totals.collected : undefined} />
  );
}

type LineCellProps = DocumentLineProps<SalesInvoice, SalesInvoiceFormOptions, SalesInvoiceValues>;

/** Harga terakhir is shown to readers of Faktur Penjualan, whom the server holds to it too. */
function useSeesLastPrices() {
  const me = useMe();
  return me.data !== undefined && can(me.data, 'sales_invoice.read');
}

function ItemCell({ form, options, saved, currency, idPrefix, index }: LineCellProps) {
  const { control, setValue } = form;
  const catalog = useCatalog(options, saved);
  const me = useMe();
  const customerId = useWatch({ control, name: 'customer_id' });
  const seesPrices = useSeesLastPrices() && customerId !== '';
  // Read here, so that a cell is drawn again only for these: with 2,000 choices a line, a query
  // nobody read from would draw them all at every fetch.
  const { data, isError, refetch } = useLastPrices(seesPrices ? customerId : '');
  const tight = useMediaQuery(windowQueries.below1366);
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
      keepsChosen
      table={itemChoiceTable({
        unitOf: (itemId) => catalog.items.get(itemId)?.unit,
        prices: seesPrices ? { data, isError, refetch } : undefined,
        minorUnit: currency.minor_unit,
        tight,
        footer: (
          <ItemChoiceFooter
            canCreate={me.data !== undefined && can(me.data, 'item.create')}
            retry={isError && data === undefined ? () => void refetch() : undefined}
          />
        ),
      })}
      onChosen={(itemId) => {
        // A chosen Item fills the line as it sells: its name and Kode Pajak.
        const item = catalog.items.get(itemId);
        if (item !== undefined) {
          setValue(linePath(index, 'description'), item.name, {
            shouldDirty: true,
            shouldValidate: true,
          });
          fillValue(form, linePath(index, 'tax_code_id'), item.defaultTaxCodeId ?? '');
        }
      }}
    />
  );
}

/** At the line's empty Harga satuan: the price its Barang/Jasa was last billed to the Pelanggan at. */
function LineLastPrice(props: LineCellProps) {
  const { form, index } = props;
  const seesPrices = useSeesLastPrices();
  const [customerId, unitPrice] = useWatch({
    control: form.control,
    name: ['customer_id', linePath(index, 'unit_price')],
  });
  return seesPrices && customerId !== '' && unitPrice.trim() === '' ? (
    <LinePriceOffer {...props} customerId={customerId} />
  ) : null;
}

/** Apart from LineLastPrice, so that only a line still without its price looks its choices up. */
function LinePriceOffer({
  form,
  options,
  saved,
  currency,
  index,
  customerId,
}: LineCellProps & { customerId: string }) {
  const catalog = useCatalog(options, saved);
  const itemId = useWatch({ control: form.control, name: linePath(index, 'item_id') });
  const { data, isError, refetch } = useLastPrices(customerId);
  const price = linePath(index, 'unit_price');
  return (
    <LastPriceOffer
      no={index + 1}
      itemId={itemId}
      unit={catalog.items.get(itemId)?.unit}
      prices={{ data, isError, refetch }}
      minorUnit={currency.minor_unit}
      onUse={(used) => {
        form.setValue(price, used, { shouldDirty: true, shouldValidate: true });
        // The offer goes with the empty price, so the focus is given to what it filled, selected:
        // what is typed next takes its place.
        form.setFocus(price, { shouldSelect: true });
      }}
    />
  );
}

/** The unit the chosen Item sells in; saving copies it onto the line. */
function UnitCell({ form, options, saved, index }: LineCellProps) {
  const catalog = useCatalog(options, saved);
  const itemId = useWatch({ control: form.control, name: linePath(index, 'item_id') });
  const unit = useLastFound(itemId, catalog.items.get(itemId)?.unit);
  return (
    <ReadValue aria-label={inLine(text.unitLabel, index + 1)} title={unit}>
      {unit ?? ''}
    </ReadValue>
  );
}

/** Jumlah of one line, recomputed as the User types. */
function AmountCell({ form, options, saved, currency, index }: LineCellProps) {
  const catalog = useCatalog(options, saved);
  const line = useWatch({ control: form.control, name: lineAt(index) });
  const preview = previewOf(line, catalog, currency);
  return (
    <ReadValue aria-label={inLine(text.amountLabel, index + 1)}>
      {isIncompleteSalesLine(line)
        ? '–'
        : preview !== null && <Amount shown={formatAmount(preview.amount, currency.minor_unit)} />}
    </ReadValue>
  );
}

const lineColumns = pricedLineColumns<SalesInvoiceValues, LineCellProps>(text, {
  first: {
    key: 'item',
    title: text.itemLabel,
    required: true,
    width: 'var(--ant-item-column-width)',
    Cell: ItemCell,
  },
  afterQuantity: [
    {
      key: 'unit',
      title: text.unitLabel,
      muted: true,
      width: 'var(--ant-unit-column-width)',
      Cell: UnitCell,
    },
  ],
  Amount: AmountCell,
  PriceOffer: LineLastPrice,
});

/**
 * The invoice as the server will work it out, recomputed as the User types: its lines, what the
 * deposits it deducts take off it, and what is left to bill.
 */
function usePreview(
  control: Control<SalesInvoiceValues>,
  catalog: Catalog,
  currency: Currency,
  saved: SalesInvoice | undefined,
) {
  const [customerId, lines, deposits, choice] = useWatch({
    control,
    name: ['customer_id', 'lines', 'deposits', 'ppn_collected_by_customer'],
  });
  const open = useOpenCustomerDeposits(customerId).data;
  const shares = deposits.map((chosen) => chosenCustomerShare(chosen, open, saved, currency));
  const deducted = {
    amount: sumAmounts(shares.map(({ amount }) => amount)),
    ppn: sumAmounts(shares.map(({ ppn }) => ppn)),
    pph23: sumAmounts(shares.map(({ pph23 }) => pph23)),
  };
  // Only a complete line counts, as on the saved Draf.
  const totals = documentTotals(
    lines.map((line) => (isCompleteSalesLine(line) ? previewOf(line, catalog, currency) : null)),
  );
  const incompleteAt = lineNumbers(lines, isIncompleteSalesLine);
  const untaxedAt = lineNumbers(lines, (line) => !isBlankLine(line) && line.tax_code_id === '');
  const nothingFilled = lines.every(isBlankLine);
  // What the deposits already carried was withheld when the Customer paid them.
  const estimate = subtractAmounts(totals.estimatedPph23, deducted.pph23);
  const ppn = previewCollected(
    invoiceVatCollector(customerId, catalog.customers.get(customerId), saved),
    totals,
    choice,
    depositsCollected(deposits),
  );
  // Never negative, as on the server: an incomplete invoice may bear less PPN than it deducts.
  const notCarried = subtractAmounts(totals.totalPpn, deducted.ppn);
  const ppnCollected = ppn.collected && compareAmounts(notCarried, '0') > 0 ? notCarried : '0';
  // The deducted deposits whose PPN is paid by the other one, which Ajukan refuses.
  const differing = !ppn.hasPpn
    ? []
    : deposits.flatMap((chosen) =>
        collectedDiffers(chosen, ppn.collected)
          ? [numberOf(chosen.customer_deposit_id, open, saved)]
          : [],
      );
  return {
    ...totals,
    ...ppn,
    differing,
    incompleteAt,
    untaxedAt,
    nothingFilled,
    // A new form is not provisional before anything is typed; a saved Draf without lines is.
    provisional: incompleteAt.length > 0 || (saved !== undefined && nothingFilled),
    estimatedPph23: compareAmounts(estimate, '0') > 0 ? estimate : '0',
    deposits: shares.length === 0 ? undefined : deducted,
    ppnCollected,
    netTotal: subtractAmounts(
      totals.total,
      sumAmounts([deducted.amount, deducted.ppn, ppnCollected]),
    ),
  };
}

/** The No. of a deducted deposit, as offered or, once no longer, as the Draf holds it. */
function numberOf(
  id: string,
  offered: readonly OpenCustomerDeposit[] | undefined,
  saved: SalesInvoice | undefined,
) {
  return (
    offered?.find((deposit) => deposit.id === id)?.number ??
    saved?.deposits.find((deposit) => deposit.customer_deposit_id === id)?.number ??
    id
  );
}

function previewOf(line: SalesInvoiceLineValues, catalog: Catalog, currency: Currency) {
  return previewLine(
    line.quantity,
    line.unit_price,
    catalog.rules.get(line.tax_code_id) ?? null,
    currency,
  );
}

/** The three figures every invoice's Total is worked out from. */
function taxFigures(totals: { subtotal: string; totalDpp: string; totalPpn: string }) {
  return [
    { id: 'sales-invoice-subtotal', label: text.subtotalLabel, amount: totals.subtotal },
    { id: 'sales-invoice-total-dpp', label: text.totalDppLabel, amount: totals.totalDpp },
    { id: 'sales-invoice-total-ppn', label: text.totalPpnLabel, amount: totals.totalPpn },
  ];
}

/** Under the lines: what the deposits take off the Total, and what the Customer withholds. */
function InvoiceTotals({ form, options, saved, currency }: PartProps) {
  const catalog = useCatalog(options, saved);
  const customerId = useWatch({ control: form.control, name: 'customer_id' });
  const totals = usePreview(form.control, catalog, currency, saved);
  const withholds = catalog.withholders.has(customerId);
  const rows = [
    ...(totals.deposits === undefined
      ? []
      : [
          {
            id: 'sales-invoice-total-deposit',
            label: text.totalDepositLabel,
            amount: totals.deposits.amount,
          },
          {
            id: 'sales-invoice-total-deposit-ppn',
            label: text.totalDepositPpnLabel,
            amount: totals.deposits.ppn,
          },
        ]),
    ...(totals.collected
      ? [
          {
            id: 'sales-invoice-ppn-collected',
            label: text.ppnCollectedLabel,
            amount: totals.ppnCollected,
          },
        ]
      : []),
    ...(withholds ? [{ ...estimatedPph23Caption, amount: totals.estimatedPph23 }] : []),
  ];
  return rows.length === 0 ? null : (
    <DocumentTotals rows={rows} minorUnit={currency.minor_unit}>
      {withholds && <Typography.Text type="secondary">{text.estimatedPph23Help}</Typography.Text>}
    </DocumentTotals>
  );
}

/**
 * The invoice's Total in the bar with what it is worked out from, or its Tagihan bersih once it
 * deducts a Uang Muka or the Pelanggan collects its PPN; the saved invoice shows the server's own
 * number.
 */
function InvoiceTotal({ form, options, saved, currency }: PartProps) {
  const totals = usePreview(form.control, useCatalog(options, saved), currency, saved);
  const total = {
    id: 'sales-invoice-total',
    label: totals.provisional ? shared.provisionalTotalLabel : text.totalLabel,
    amount: totals.total,
  };
  return totals.deposits === undefined && !totals.collected ? (
    <TotalFigure before={taxFigures(totals)} {...total} minorUnit={currency.minor_unit} />
  ) : (
    <TotalFigure
      before={[...taxFigures(totals), total]}
      id="sales-invoice-net-total"
      label={totals.provisional ? shared.provisionalNetTotalLabel : text.netTotalLabel}
      amount={totals.netTotal}
      minorUnit={currency.minor_unit}
    />
  );
}

/**
 * Ajukan refuses a Total that is not above 0 or is less than the Uang Muka deducted from it, PPN
 * dipungut Pelanggan for a Pelanggan who collects none, and a Uang Muka whose PPN the other one
 * pays. A choice other than the fill-in is only pointed out.
 */
function useInvoiceStanding({ form, options, saved, currency }: PartProps) {
  const totals = usePreview(form.control, useCatalog(options, saved), currency, saved);
  const ppn = collectedStanding(totals, text);
  const differ = totals.differing.length > 0;
  const lacking =
    totals.incompleteAt.length > 0
      ? shared.incompleteLines(totals.incompleteAt)
      : totals.nothingFilled
        ? shared.noLines
        : undefined;
  return {
    ...(lacking === undefined ? {} : { lacking }),
    blocks:
      lacking !== undefined ||
      !isPositive(totals.total) ||
      compareAmounts(totals.netTotal, '0') < 0 ||
      ppn.blocks ||
      differ,
    notes: [
      ...ppn.notes,
      ...(differ ? [text.collectedDepositsDiffer(totals.differing.join(', '))] : []),
      // Told, never held: a service without PPN is a real one.
      ...(totals.untaxedAt.length > 0 ? [shared.untaxedLines(totals.untaxedAt)] : []),
    ],
  };
}

/** The Uang Muka a Draf may deduct stand under its lines and take from its figures. */
function useDepositsAnswered(draft: SalesInvoice | undefined) {
  return answeredSinceOpened(useOpenCustomerDeposits(draft?.customer.id ?? ''));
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
  schema: (currency) => salesInvoiceSchema(currency),
  defaults: (invoice, day) =>
    invoice === undefined ? newSalesInvoiceValues(day) : salesInvoiceValues(invoice),
  fields: (lines, _more, values) => salesInvoiceFields(lines, values.deposits.length),
  toInput: salesInvoiceInput,
  emptyLine,
  held: (invoice) => [
    invoice.customer,
    ...invoice.lines.flatMap((line) => [line.item, line.tax_code, line.cost_center]),
  ],
  focusFirstEmpty: ['customer_id', 'invoice_date'],
  useStanding: useInvoiceStanding,
  useAnswered: useDepositsAnswered,
  dropsBlankLines: true,
  needsLine: { field: 'item_id', message: text.itemRequired },
  Header: InvoiceHeader,
  framed: {
    columns: lineColumns,
    Section: InvoiceDeposits,
    Aside: InvoiceAside,
    Total: InvoiceTotal,
  },
  Totals: InvoiceTotals,
  help: messages.help.salesInvoiceForm,
};

/** The form of a Faktur Penjualan copied from another. */
function NewSalesInvoiceCopy({ sourceId }: { sourceId: string }) {
  const source = useSourceDocument(salesInvoices, sourceId);
  // The day of the copy, the same for the fields and for what is said about them.
  const [day] = useState(today);
  return (
    <FilledDocumentForm
      form={salesInvoiceForm}
      source={{ query: source, notFound: text.sourceNotFound, loadFailed: text.sourceLoadFailed }}
      fill={() => source.data}
      values={(invoice, options) => salesInvoiceCopy(invoice, options, day).values}
      filled
      notice={(invoice, options) => {
        const { summary, changes, emptied, untaxed } = salesInvoiceCopy(invoice, options, day);
        return (
          <CopyNotice
            title={text.copiedFrom(invoice.number ?? invoice.draft_code)}
            summary={summary}
            changes={changes}
            emptiedTitle={text.copiedEmptied}
            emptied={emptied}
            consequence={untaxed}
          />
        );
      }}
    />
  );
}

export function NewSalesInvoicePage() {
  const { copy_of, customer_id } = newRoute.useSearch();
  return copy_of === undefined ? (
    <DocumentFormPage
      // Opened again for another party, the form starts over.
      key={customer_id ?? ''}
      form={
        customer_id === undefined
          ? salesInvoiceForm
          : openedFor(salesInvoiceForm, (options) =>
              options.customers.some(({ id }) => id === customer_id) ? { customer_id } : {},
            )
      }
    />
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
