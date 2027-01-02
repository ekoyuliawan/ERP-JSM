import type { ReactNode } from 'react';
import type { Control } from 'react-hook-form';

import type { MoneyHeaderValues } from '../lib/documentForm';
import { DateField } from './DocumentFormFields';
import { HeaderField } from './HeaderFields';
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
