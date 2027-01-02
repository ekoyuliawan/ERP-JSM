import type { ReactNode } from 'react';
import type { Control } from 'react-hook-form';

import {
  type MoneyHeaderValues,
  moneyHeaderControl,
  type NominalValues,
  nominalControl,
} from '../lib/documentForm';
import { formatAmount } from '../lib/money';
import { DateField, NumberInput } from './DocumentFormFields';
import { HeaderField, HeaderFields } from './HeaderFields';
import { NotesField } from './NotesField';
import { TextField } from './TextField';

interface MoneyHeaderFieldsProps {
  control: Control<MoneyHeaderValues>;
  idPrefix: string;
  text: { dateLabel: string; referenceLabel: string; notesLabel: string };
  /** The one HeaderField beside the date: the Nominal, or who the money went to or came from. */
  beside: ReactNode;
}

/**
 * Tanggal, one field beside it, then Referensi and Catatan: what the header of every document that
 * moves money asks, inside HeaderFields.
 */
export function MoneyHeaderFields({ control, idPrefix, text, beside }: MoneyHeaderFieldsProps) {
  return (
    <>
      <HeaderField>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="document_date"
          label={text.dateLabel}
          id={`${idPrefix}-date`}
          required
          posts
        />
      </HeaderField>
      {beside}
      <HeaderField holds="number">
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="reference"
          label={text.referenceLabel}
        />
      </HeaderField>
      <NotesField control={control} idPrefix={idPrefix} name="notes" label={text.notesLabel} />
    </>
  );
}

/**
 * The MoneyHeaderFields of a document of one Nominal, on a line of their own under its choices: one
 * of them a Rekening Kas/Bank wide enough for its name, which left Catatan alone on a second line
 * (#806).
 */
export function NominalHeaderLine<Values extends MoneyHeaderValues & NominalValues>({
  control,
  idPrefix,
  text,
  minorUnit,
}: {
  control: Control<Values>;
  idPrefix: string;
  text: MoneyHeaderFieldsProps['text'] & { amountLabel: string };
  minorUnit: number;
}) {
  return (
    <HeaderFields short>
      <MoneyHeaderFields
        control={moneyHeaderControl(control)}
        idPrefix={idPrefix}
        text={text}
        beside={
          <HeaderField holds="amount">
            <NumberInput
              control={nominalControl(control)}
              idPrefix={idPrefix}
              name="amount"
              label={text.amountLabel}
              id={`${idPrefix}-amount`}
              required
              width="100%"
              format={(amount) => formatAmount(amount, minorUnit)}
            />
          </HeaderField>
        }
      />
    </HeaderFields>
  );
}
