import { NoteIcon } from '@phosphor-icons/react/dist/csr/Note';
import { type Control, type FieldPathByValue, type FieldValues } from 'react-hook-form';

import { useController } from '../lib/formController';
import { FoldedFields } from './FoldedFields';
import { TextField } from './TextField';

interface NotesFieldProps<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, string>,
> {
  control: Control<Values>;
  name: Name;
  idPrefix: string;
  label: string;
}

/** The Catatan of a document, folded behind a button that marks whether it holds something. */
export function NotesField<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, string>,
>({ control, name, idPrefix, label }: NotesFieldProps<Values, Name>) {
  const { field, fieldState } = useController({ control, name });
  const held: unknown = field.value;
  return (
    <FoldedFields
      label={label}
      icon={<NoteIcon aria-hidden />}
      isFilled={typeof held === 'string' && held.trim() !== ''}
      isInvalid={fieldState.invalid}
    >
      <TextField
        control={control}
        idPrefix={idPrefix}
        name={name}
        label={label}
        multiline
        rows={2}
      />
    </FoldedFields>
  );
}
