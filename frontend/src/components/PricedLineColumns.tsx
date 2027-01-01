import { Flex } from 'antd';
import type { Control, UseFormReturn } from 'react-hook-form';

import type { Currency } from '../lib/api/client';
import {
  linePath,
  type PricedLinedValues,
  pricedLinesControl,
  type Ref,
} from '../lib/documentForm';
import { messages } from '../lib/messages';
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

function QuantityField({ index, text, ...field }: PricedFieldProps) {
  return (
    <NumberInput
      {...field}
      name={linePath(index, 'quantity')}
      label={text.quantityLabel}
      line={index + 1}
      required
      width="100%"
      format={formatQuantity}
      // The column is too narrow for its name, which the head says.
      placeholder={messages.documentForm.quantityPlaceholder}
    />
  );
}

function PriceField({
  currency,
  index,
  text,
  ...field
}: PricedFieldProps & { currency: Currency }) {
  return (
    <NumberInput
      {...field}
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
  onChosen,
  ...field
}: PricedFieldProps & { taxCodes: readonly Ref[]; onChosen?: (() => void) | undefined }) {
  return (
    <RefSelect
      {...field}
      {...(onChosen !== undefined && { onChosen })}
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
  /** Called once the User chooses or clears a line's Kode Pajak. */
  onTaxCodeChosen?: (props: Props) => void;
  /** Under the Harga satuan, such as a price to be had for it. */
  PriceOffer?: LineColumn<Props>['Cell'];
  /** Beside the Kode Pajak: a mark on the line's taxes, such as one the User changed. */
  TaxMark?: LineColumn<Props>['Cell'];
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
    onTaxCodeChosen,
    PriceOffer,
    TaxMark,
  }: OwnColumns<Props & PricedCellProps<Values>>,
): readonly LineColumn<Props & PricedCellProps<Values>>[] {
  const cell = ({ form, idPrefix, index }: PricedCellProps<Values>) => ({
    control: pricedLinesControl(form.control),
    idPrefix,
    index,
    text,
  });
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
      Cell: (props) => <QuantityField {...cell(props)} />,
    },
    ...afterQuantity,
    {
      key: 'price',
      title: text.unitPriceLabel,
      required: true,
      align: 'end',
      width: 'var(--ant-amount-column-width)',
      Cell: (props) => (
        <>
          <PriceField {...cell(props)} currency={props.currency} />
          {PriceOffer !== undefined && <PriceOffer {...props} />}
        </>
      ),
    },
    {
      key: 'tax-code',
      title: text.taxCodeLabel,
      width:
        TaxMark === undefined
          ? 'var(--ant-tax-column-width)'
          : 'var(--ant-marked-tax-column-width)',
      Cell: (props) => {
        const field = (
          <TaxCodeField
            {...cell(props)}
            taxCodes={props.options.tax_codes}
            onChosen={
              onTaxCodeChosen &&
              (() => {
                onTaxCodeChosen(props);
              })
            }
          />
        );
        return TaxMark === undefined ? (
          field
        ) : (
          <Flex align="center">
            <div style={{ flex: 1, minWidth: 0 }}>{field}</div>
            <TaxMark {...props} />
          </Flex>
        );
      },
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
      reads: true,
      Cell: Amount,
    },
  ];
}
