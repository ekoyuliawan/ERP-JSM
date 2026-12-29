import type { Control, FieldPath, FieldValues } from 'react-hook-form';

import { messages } from '../lib/messages';
import { gridList } from './DocumentFormFields';
import { FormField } from './FormField';
import { ReadValue } from './ReadValue';
import { type SelectChoice, SelectInput } from './SelectInput';

interface LineDocumentCellProps<Values extends FieldValues, Name extends FieldPath<Values>> {
  control: Control<Values>;
  /** The field of the line that holds the chosen document, "" while none is. */
  name: Name;
  idPrefix: string;
  /** The column's name, said with the line. */
  label: string;
  /** The line, counted from 1. */
  line: number;
  placeholder: string;
  /** Asked only while the list is shown, so a chosen line formats nothing on each keystroke. */
  options: () => SelectChoice<string>[];
  /** What the lines already hold: a document on another line is not offered here. */
  taken: ReadonlySet<string>;
  /** Fills the rest of the line, once the field holds the choice. */
  onChoose: (value: string) => void;
  /** What the chosen document is shown as, and said of it on hover. */
  shown: string;
  title: string;
  /** More about the chosen document, only said to a screen reader. */
  details?: { id: string; text: string };
}

/** The document of a line: chosen among those offered, then shown and no longer changed. */
export function LineDocumentCell<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  line,
  placeholder,
  options,
  taken,
  onChoose,
  shown,
  title,
  details,
}: LineDocumentCellProps<Values, Name>) {
  const named = messages.documentForm.inLine(label, line);
  return (
    <FormField control={control} name={name} idPrefix={idPrefix} required ownOnly>
      {(field, describedBy, isLeftWrong) => {
        if (field.value === '') {
          return (
            <SelectInput
              ref={field.ref}
              aria-label={named}
              value={null}
              placeholder={placeholder}
              style={{ width: '100%' }}
              popupMatchSelectWidth={false}
              suffix={gridList.suffix}
              isWrong={isLeftWrong}
              showSearch={{ optionFilterProp: 'label' }}
              options={options().filter(({ value }) => !taken.has(value))}
              onChange={(value: string) => {
                field.onChange(value);
                onChoose(value);
              }}
              {...describedBy}
            />
          );
        }
        const description = [details?.id, describedBy['aria-describedby']]
          .filter((id) => id !== undefined)
          .join(' ');
        return (
          <>
            {/* Focusable, so an error the server puts on the chosen document can focus it. */}
            <ReadValue
              ref={field.ref}
              tabIndex={-1}
              aria-label={named}
              title={title}
              aria-invalid={describedBy['aria-invalid']}
              aria-describedby={description === '' ? undefined : description}
            >
              {shown}
            </ReadValue>
            {details !== undefined && (
              <span id={details.id} hidden>
                {details.text}
              </span>
            )}
          </>
        );
      }}
    </FormField>
  );
}
