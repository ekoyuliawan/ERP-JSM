import { Flex, Tag, Typography, theme } from 'antd';
import type { ReactNode } from 'react';
import { type UseFormReturn, useWatch } from 'react-hook-form';

import type { CashMovementFormOptions, Currency } from '../lib/api/client';
import {
  type CashMovementFormValues,
  cashMovementControl,
  cashMovementNetTotal,
} from '../lib/cashMovementForm';
import { amountLinesControl, linePath } from '../lib/documentForm';
import { formatAmount, isPositive } from '../lib/money';
import { type AmountLineText, AmountLineFields } from './AmountLineFields';
import { DateField, LineText, RefSelect } from './DocumentFormFields';
import { TextField } from './TextField';

/** The texts of a cash movement's form; each document's messages hold them under these names. */
export interface CashMovementFormText extends AmountLineText {
  cashAccountLabel: string;
  dateLabel: string;
  referenceLabel: string;
  notesLabel: string;
  descriptionLabel: string;
  linesHelp: string;
  netTotalLabel: string;
  notPositive: string;
}

interface CashMovementPartProps<Values extends CashMovementFormValues> {
  form: UseFormReturn<Values>;
  /** Makes the inputs' ids unique on the page, e.g. "cash-receipt". */
  idPrefix: string;
  text: CashMovementFormText;
}

interface CashMovementHeaderProps<
  Values extends CashMovementFormValues,
> extends CashMovementPartProps<Values> {
  options: CashMovementFormOptions;
  /** The field of the party the movement names, which each document types for itself. */
  counterparty: ReactNode;
}

/** The fields above the lines of a Kas Keluar or Kas Masuk, with its party between them. */
export function CashMovementHeader<Values extends CashMovementFormValues>({
  form,
  idPrefix,
  text,
  options,
  counterparty,
}: CashMovementHeaderProps<Values>) {
  const { token } = theme.useToken();
  const control = cashMovementControl(form.control);
  return (
    <>
      <Flex gap={token.marginMD} wrap>
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="cash_account_id"
          label={text.cashAccountLabel}
          id={`${idPrefix}-cash-account`}
          width={280}
          offered={options.cash_accounts}
        />
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="document_date"
          label={text.dateLabel}
          id={`${idPrefix}-date`}
        />
        <Flex vertical flex={1}>
          {counterparty}
        </Flex>
        <Flex vertical flex={1}>
          <TextField
            control={control}
            idPrefix={idPrefix}
            name="reference"
            label={text.referenceLabel}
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
      <Typography.Paragraph type="secondary">{text.linesHelp}</Typography.Paragraph>
    </>
  );
}

interface CashMovementLineProps<
  Values extends CashMovementFormValues,
> extends CashMovementPartProps<Values> {
  options: CashMovementFormOptions;
  currency: Currency;
  /** The line's 0-based place in the form's lines. */
  index: number;
}

/** One line of a Kas Keluar or Kas Masuk: the amount line's fields, then its Keterangan. */
export function CashMovementLineFields<Values extends CashMovementFormValues>({
  form,
  idPrefix,
  text,
  options,
  currency,
  index,
}: CashMovementLineProps<Values>) {
  return (
    <>
      <AmountLineFields
        control={amountLinesControl(form.control)}
        idPrefix={idPrefix}
        index={index}
        currency={currency}
        accounts={options.accounts}
        costCenters={options.cost_centers}
        text={text}
      />
      <LineText
        control={cashMovementControl(form.control)}
        idPrefix={idPrefix}
        name={linePath(index, 'description')}
        label={text.descriptionLabel}
        line={index + 1}
        width={220}
      />
    </>
  );
}

interface CashMovementNetTotalProps<
  Values extends CashMovementFormValues,
> extends CashMovementPartProps<Values> {
  currency: Currency;
  /** The Sisi whose lines add to the total: Debit leaves the Rekening, Kredit enters it. */
  positiveSide: 'DEBIT' | 'CREDIT';
}

/** The total that moves through the Rekening Kas/Bank, recomputed as the User types. */
export function CashMovementNetTotal<Values extends CashMovementFormValues>({
  form,
  idPrefix,
  text,
  currency,
  positiveSide,
}: CashMovementNetTotalProps<Values>) {
  const { token } = theme.useToken();
  const lines = useWatch({ control: cashMovementControl(form.control), name: 'lines' });
  const total = cashMovementNetTotal(lines, positiveSide);
  return (
    <Flex
      justify="end"
      align="center"
      gap={token.marginLG}
      style={{ marginBottom: token.marginMD }}
    >
      <span style={{ whiteSpace: 'nowrap' }}>
        <span id={`${idPrefix}-net-total`}>{text.netTotalLabel}</span>:{' '}
        <output aria-labelledby={`${idPrefix}-net-total`}>
          {formatAmount(total, currency.minor_unit)}
        </output>
      </span>
      {!isPositive(total) && <Tag color="warning">{text.notPositive}</Tag>}
    </Flex>
  );
}
