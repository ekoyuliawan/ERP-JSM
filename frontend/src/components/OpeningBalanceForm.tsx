import { Col, Typography } from 'antd';
import { type Control, type FieldValues, useWatch } from 'react-hook-form';

import type { Currency } from '../lib/api/client';
import { linePath, openingControl } from '../lib/documentForm';
import { formatAmount, parseAmount, sumAmounts } from '../lib/money';
import { DateField, LineDate, LineText, NumberInput } from './DocumentFormFields';
import { TotalFigure } from './DocumentTotals';
import { HeaderFields } from './HeaderFields';
import type { LineColumn } from './LineGrid';
import { TextField } from './TextField';

/** The name of a field of the lines a form holds, so a column cannot bind to one that is not there. */
type LineField<Values> = Values extends { lines: (infer Line)[] } ? keyof Line & string : never;

/** What the two Saldo Awal forms share: the date and note, the grid's cells, and the Total. */
export interface OpeningCellProps<Values extends FieldValues> {
  form: { control: Control<Values> };
  currency: Currency;
  idPrefix: string;
  index: number;
}

export function OpeningHeader<Values extends FieldValues>({
  control,
  idPrefix,
  text,
}: {
  control: Control<Values>;
  idPrefix: string;
  text: { dateLabel: string; notesLabel: string; linesHelp: string };
}) {
  const opening = openingControl(control);
  return (
    <>
      <HeaderFields>
        <Col span={6}>
          <DateField
            control={opening}
            idPrefix={idPrefix}
            name="document_date"
            label={text.dateLabel}
            id={`${idPrefix}-date`}
            required
          />
        </Col>
        <Col span={18}>
          <TextField
            control={opening}
            idPrefix={idPrefix}
            name="notes"
            label={text.notesLabel}
            multiline
          />
        </Col>
      </HeaderFields>
      <Typography.Text type="secondary">{text.linesHelp}</Typography.Text>
    </>
  );
}

/** The column of the old document's number, typed as it was. */
export function openingNumberColumn<Values extends FieldValues>(
  field: LineField<Values>,
  title: string,
): LineColumn<OpeningCellProps<Values>> {
  return {
    key: field,
    title,
    required: true,
    Cell: ({ form, idPrefix, index }) => (
      <LineText
        control={openingControl(form.control)}
        idPrefix={idPrefix}
        name={linePath(index, field)}
        label={title}
        line={index + 1}
        required
        width="100%"
      />
    ),
  };
}

/** A column for one of a line's two dates. */
export function openingDateColumn<Values extends FieldValues>(
  field: LineField<Values>,
  title: string,
): LineColumn<OpeningCellProps<Values>> {
  return {
    key: field,
    title,
    required: true,
    width: 'var(--ant-date-column-width)',
    Cell: ({ form, idPrefix, index }) => (
      <LineDate
        control={openingControl(form.control)}
        idPrefix={idPrefix}
        name={linePath(index, field)}
        label={title}
        line={index + 1}
        required
        width="100%"
      />
    ),
  };
}

/** A column for one of a line's amounts. */
export function openingAmountColumn<Values extends FieldValues>(
  field: LineField<Values>,
  title: string,
  required: boolean,
): LineColumn<OpeningCellProps<Values>> {
  return {
    key: field,
    title,
    required,
    align: 'end',
    width: 'var(--ant-amount-column-width)',
    Cell: ({ form, currency, idPrefix, index }) => (
      <NumberInput
        control={openingControl(form.control)}
        idPrefix={idPrefix}
        name={linePath(index, field)}
        label={title}
        line={index + 1}
        required={required}
        width="100%"
        format={(amount) => formatAmount(amount, currency.minor_unit)}
      />
    ),
  };
}

/** What the rows typed so far add up to; a row not yet a valid amount counts as nothing. */
export function OpeningTotal<Values extends FieldValues>({
  control,
  currency,
  idPrefix,
  label,
}: {
  control: Control<Values>;
  currency: Currency;
  idPrefix: string;
  label: string;
}) {
  const lines = useWatch({ control: openingControl(control), name: 'lines' });
  const total = sumAmounts(
    lines.flatMap((line) => {
      const amount = parseAmount(line.outstanding_amount ?? '');
      return amount === null ? [] : [amount];
    }),
  );
  return (
    <TotalFigure
      id={`${idPrefix}-total`}
      label={label}
      amount={total}
      minorUnit={currency.minor_unit}
    />
  );
}
