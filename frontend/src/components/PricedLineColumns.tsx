import type { Control, UseFormReturn } from 'react-hook-form';

import type { Currency } from '../lib/api/client';
import {
  linePath,
  type PricedLinedValues,
  pricedLinesControl,
  type Ref,
} from '../lib/documentForm';
import { formatAmount, formatQuantity } from '../lib/money';
import { LineText, NumberInput, RefSelect } from './DocumentFormFields';
import type { LineColumn } from './LineGrid';

/** The labels of the fields of a priced line, from its document's own messages. */
export interface PricedLineText {
  descriptionLabel: string;
  quantityLabel: string;
  unitPriceLabel: string;
  taxCodeLabel: string;
  noTax: string;
  costCenterLabel: string;
  amountLabel: string;
}

/** What a cell of a priced line is given. */
export interface PricedCellProps<Values extends PricedLinedValues> {
  form: UseFormReturn<Values>;
  options: { tax_codes: readonly Ref[]; cost_centers: readonly Ref[] };
  currency: Currency;
  idPrefix: string;
  index: number;
}

interface PricedFieldProps {
  /** The document's control, seen as only its priced lines (documentForm.pricedLinesControl). */
  control: Control<PricedLinedValues>;
  idPrefix: string;
  /** The line's 0-based place in the form's lines. */
  index: number;
  text: PricedLineText;
}

/** Told when the User changes what a line's amount or tax comes from. */
interface Typed {
  onTyped?: (() => void) | undefined;
}

function DescriptionField({ index, text, ...field }: PricedFieldProps) {
  return (
    <LineText
      {...field}
      name={linePath(index, 'description')}
      label={text.descriptionLabel}
      line={index + 1}
      required
      width="100%"
    />
  );
}

function QuantityField({ index, text, onTyped, ...field }: PricedFieldProps & Typed) {
  return (
    <NumberInput
      {...field}
      {...(onTyped !== undefined && { onTyped })}
      name={linePath(index, 'quantity')}
      label={text.quantityLabel}
      line={index + 1}
      required
      width="100%"
      format={formatQuantity}
    />
  );
}

function PriceField({
  currency,
  index,
  text,
  onTyped,
  ...field
}: PricedFieldProps & Typed & { currency: Currency }) {
  return (
    <NumberInput
      {...field}
      {...(onTyped !== undefined && { onTyped })}
      name={linePath(index, 'unit_price')}
      label={text.unitPriceLabel}
      line={index + 1}
      required
      width="100%"
      format={(price) => formatAmount(price, currency.minor_unit)}
    />
  );
}

function TaxCodeField({
  taxCodes,
  index,
  text,
  onTyped,
  ...field
}: PricedFieldProps & Typed & { taxCodes: readonly Ref[] }) {
  return (
    <RefSelect
      {...field}
      {...(onTyped !== undefined && { onChosen: onTyped })}
      name={linePath(index, 'tax_code_id')}
      label={text.taxCodeLabel}
      line={index + 1}
      placeholder={text.noTax}
      width="100%"
      shows="code"
      offered={taxCodes}
      clearable
    />
  );
}

function CostCenterField({
  costCenters,
  index,
  text,
  ...field
}: PricedFieldProps & { costCenters: readonly Ref[] }) {
  return (
    <RefSelect
      {...field}
      name={linePath(index, 'cost_center_id')}
      label={text.costCenterLabel}
      line={index + 1}
      width="100%"
      shows="code"
      offered={costCenters}
      clearable
    />
  );
}

/** The columns a document puts around those of every priced line. */
interface OwnColumns<Props> {
  /** What the line is about, e.g. its Item or Akun. */
  first: LineColumn<Props>;
  /** Between Qty and Harga satuan, e.g. the unit the Item sells in. */
  afterQuantity?: readonly LineColumn<Props>[];
  /** Jumlah, which each document works out in its own way. */
  Amount: LineColumn<Props>['Cell'];
  /** Called once the User changes a line's Kuantitas, Harga satuan or Kode Pajak. */
  onPricingChanged?: (props: Props) => void;
}

/**
 * What every document that sells or buys asks of a line: Deskripsi, Qty, Harga satuan, Kode
 * Pajak, Pusat Biaya, and the Jumlah they give, as columns of its line grid.
 */
export function pricedLineColumns<Values extends PricedLinedValues, Props>(
  text: PricedLineText,
  {
    first,
    afterQuantity = [],
    Amount,
    onPricingChanged,
  }: OwnColumns<Props & PricedCellProps<Values>>,
): readonly LineColumn<Props & PricedCellProps<Values>>[] {
  const cell = ({ form, idPrefix, index }: PricedCellProps<Values>) => ({
    control: pricedLinesControl(form.control),
    idPrefix,
    index,
    text,
  });
  const changed = (props: Props & PricedCellProps<Values>) =>
    onPricingChanged === undefined
      ? undefined
      : () => {
          onPricingChanged(props);
        };
  return [
    first,
    {
      key: 'description',
      title: text.descriptionLabel,
      required: true,
      Cell: (props) => <DescriptionField {...cell(props)} />,
    },
    {
      key: 'quantity',
      title: text.quantityLabel,
      required: true,
      align: 'end',
      width: 'var(--ant-quantity-column-width)',
      Cell: (props) => <QuantityField {...cell(props)} onTyped={changed(props)} />,
    },
    ...afterQuantity,
    {
      key: 'price',
      title: text.unitPriceLabel,
      required: true,
      align: 'end',
      width: 'var(--ant-amount-column-width)',
      Cell: (props) => (
        <PriceField {...cell(props)} currency={props.currency} onTyped={changed(props)} />
      ),
    },
    {
      key: 'tax-code',
      title: text.taxCodeLabel,
      width: 'var(--ant-code-column-width)',
      Cell: (props) => (
        <TaxCodeField
          {...cell(props)}
          taxCodes={props.options.tax_codes}
          onTyped={changed(props)}
        />
      ),
    },
    {
      key: 'cost-center',
      title: text.costCenterLabel,
      width: 'var(--ant-code-column-width)',
      Cell: (props) => (
        <CostCenterField {...cell(props)} costCenters={props.options.cost_centers} />
      ),
    },
    {
      key: 'amount',
      title: text.amountLabel,
      align: 'end',
      width: 'var(--ant-amount-column-width)',
      Cell: Amount,
    },
  ];
}
