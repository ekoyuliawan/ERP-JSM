import type { ReactNode } from 'react';
import type { Control, FieldPath, FieldValues } from 'react-hook-form';

import { messages } from '../lib/messages';
import { FormField } from './FormField';
import styles from './LineDocumentCell.module.css';
import { ReadValue } from './ReadValue';

interface LineDocumentCellProps<Values extends FieldValues, Name extends FieldPath<Values>> {
  control: Control<Values>;
  /** The field of the line that holds the document; none while the row is not picked. */
  name: Name | undefined;
  idPrefix: string;
  /** The column's name, said with the row. */
  label: string;
  /** The row, counted from 1. */
  line: number;
  /** What the document is shown as, and said of it on hover. */
  shown: string;
  title: string;
  /** More about the document, only said to a screen reader. */
  details?: { id: string; text: string };
  /** What else is seen of it, beside what it is shown as, on the row's one line. */
  beside?: ReactNode;
}

/** The document of a row, which a server error on its line is told on. */
export function LineDocumentCell<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  line,
  shown,
  title,
  details,
  beside,
}: LineDocumentCellProps<Values, Name>) {
  const named = messages.documentForm.inLine(label, line);
  const hidden = details !== undefined && (
    <span id={details.id} hidden>
      {details.text}
    </span>
  );
  const row = (value: ReactNode) =>
    beside === undefined ? (
      value
    ) : (
      <div className={styles.cell}>
        <div className={styles.row}>
          {value}
          {beside}
        </div>
      </div>
    );
  if (name === undefined) {
    return (
      <>
        {row(
          <ReadValue aria-label={named} title={title} aria-describedby={details?.id}>
            {shown}
          </ReadValue>,
        )}
        {hidden}
      </>
    );
  }
  return (
    <FormField control={control} name={name} idPrefix={idPrefix}>
      {(field, describedBy) => {
        const description = [details?.id, describedBy['aria-describedby']]
          .filter((id) => id !== undefined)
          .join(' ');
        return (
          <>
            {/* Focusable, so an error the server puts on the document can focus it. */}
            {row(
              <ReadValue
                ref={field.ref}
                tabIndex={-1}
                aria-label={named}
                title={title}
                aria-invalid={describedBy['aria-invalid']}
                aria-describedby={description === '' ? undefined : description}
              >
                {shown}
              </ReadValue>,
            )}
            {hidden}
          </>
        );
      }}
    </FormField>
  );
}
