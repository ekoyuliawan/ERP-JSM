import type { ReactNode } from 'react';
import { type UseFormReturn, useWatch } from 'react-hook-form';

import type { CashMovementFormOptions, Currency } from '../lib/api/client';
import {
  type CashMovementFormValues,
  cashMovementControl,
  cashMovementNetTotal,
} from '../lib/cashMovementForm';
import {
  isBlankLine,
  isIncompleteAmountLine,
  linePath,
  moneyHeaderControl,
} from '../lib/documentForm';
import { lineNumbers } from '../lib/lineChecks';
import { messages } from '../lib/messages';
import { isPositive } from '../lib/money';
import { type AmountCellProps, type AmountLineText, amountLineColumns } from './AmountLineColumns';
import { LineText, RefSelect } from './DocumentFormFields';
import { TotalFigure } from './DocumentTotals';
import { HeaderField, HeaderFields, HeaderNote } from './HeaderFields';
import type { LineColumn } from './LineGrid';
import { MoneyHeaderFields } from './MoneyHeaderFields';

/** The texts of a cash movement's form; each document's messages hold them under these names. */
export interface CashMovementFormText extends AmountLineText {
  cashAccountLabel: string;
  dateLabel: string;
  referenceLabel: string;
  notesLabel: string;
  descriptionLabel: string;
  linesHelp: string;
  netTotalLabel: string;
  provisionalNetTotalLabel: string;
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

/** The fields above the lines of a Kas Keluar or Kas Masuk, with its party among them. */
export function CashMovementHeader<Values extends CashMovementFormValues>({
  form,
  idPrefix,
  text,
  options,
  counterparty,
}: CashMovementHeaderProps<Values>) {
  const control = cashMovementControl(form.control);
  return (
    <>
      <HeaderFields>
        <HeaderField holds="cashAccount">
          <RefSelect
            control={control}
            idPrefix={idPrefix}
            name="cash_account_id"
            label={text.cashAccountLabel}
            id={`${idPrefix}-cash-account`}
            required
            width="100%"
            offered={options.cash_accounts}
            nameOnceChosen
          />
        </HeaderField>
        <MoneyHeaderFields
          control={moneyHeaderControl(form.control)}
          idPrefix={idPrefix}
          text={text}
          beside={<HeaderField holds="name">{counterparty}</HeaderField>}
        />
      </HeaderFields>
      <HeaderNote>{text.linesHelp}</HeaderNote>
    </>
  );
}

/** The columns of a Kas Keluar or Kas Masuk: the amount line's, then its Keterangan. */
export function cashMovementColumns<Values extends CashMovementFormValues>(
  text: CashMovementFormText,
): readonly LineColumn<AmountCellProps<Values>>[] {
  return [
    ...amountLineColumns<Values>(text),
    {
      key: 'description',
      title: text.descriptionLabel,
      Cell: ({ form, idPrefix, index }) => (
        <LineText
          control={cashMovementControl(form.control)}
          idPrefix={idPrefix}
          name={linePath(index, 'description')}
          label={text.descriptionLabel}
          line={index + 1}
          width="100%"
        />
      ),
    },
  ];
}

interface CashMovementNetTotalProps<
  Values extends CashMovementFormValues,
> extends CashMovementPartProps<Values> {
  currency: Currency;
  /** The Sisi whose lines add to the total: Debit leaves the Rekening, Kredit enters it. */
  positiveSide: 'DEBIT' | 'CREDIT';
}

/** The total that moves through the Rekening Kas/Bank, in the bar, as the User types. */
export function CashMovementNetTotal<Values extends CashMovementFormValues>({
  form,
  idPrefix,
  text,
  currency,
  positiveSide,
}: CashMovementNetTotalProps<Values>) {
  const lines = useWatch({ control: cashMovementControl(form.control), name: 'lines' });
  return (
    <TotalFigure
      id={`${idPrefix}-net-total`}
      label={
        lines.some(isIncompleteAmountLine) ? text.provisionalNetTotalLabel : text.netTotalLabel
      }
      amount={cashMovementNetTotal(lines, positiveSide)}
      minorUnit={currency.minor_unit}
    />
  );
}

/**
 * What keeps the movement from Ajukan: a line still incomplete or none at all, which a Draf is saved
 * with, or else a Total bersih of 0 or less.
 */
export function useCashMovementStanding<Values extends CashMovementFormValues>(
  form: UseFormReturn<Values>,
  positiveSide: 'DEBIT' | 'CREDIT',
  text: { notPositive: string },
) {
  const lines = useWatch({ control: cashMovementControl(form.control), name: 'lines' });
  const incompleteAt = lineNumbers(lines, isIncompleteAmountLine);
  if (incompleteAt.length > 0) {
    return { blocks: true, lacking: messages.documentForm.incompleteLines(incompleteAt) };
  }
  if (lines.every(isBlankLine)) {
    return { blocks: true, lacking: messages.documentForm.noLines };
  }
  return isPositive(cashMovementNetTotal(lines, positiveSide))
    ? undefined
    : { said: text.notPositive, blocks: true };
}
