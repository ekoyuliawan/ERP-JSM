import { Checkbox, Form, theme } from 'antd';
import { type Control, type FieldPathByValue, type FieldValues } from 'react-hook-form';

import { Controller } from '../lib/formController';
import styles from './CheckboxField.module.css';

interface CheckboxFieldProps<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, boolean | null>,
> {
  control: Control<Values>;
  name: Name;
  label: string;
  /** Makes the ids of what is said of the box unique on the page, e.g. "vendor". */
  idPrefix: string;
  /** Written under the box, and read with it. */
  note?: string | undefined;
  /** Puts the note beside the box, on one line with it. */
  beside?: boolean | undefined;
  /** Written over the box, level with the labels of the isian beside it. */
  heading?: string | undefined;
  disabled?: boolean | undefined;
  /** What the box shows in place of the value, for a value that may follow something else. */
  checked?: boolean | undefined;
}

/**
 * The line of a `beside` box that has nothing to choose yet, kept so that the lines of the document
 * do not move under the User when the box comes.
 */
export function CheckboxRoom() {
  // The token, not its CSS variable: a part of a form may set its isian lower than the page's.
  const { token } = theme.useToken();
  return <div className={styles.room} style={{ height: token.controlHeight }} />;
}

/** A tick of a form, with its note and what is wrong with it tied to the box. */
export function CheckboxField<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, boolean | null>,
>({
  control,
  name,
  label,
  idPrefix,
  note,
  beside,
  heading,
  disabled,
  checked,
}: CheckboxFieldProps<Values, Name>) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const help = fieldState.error?.message;
        const helpId = `${idPrefix}-${name}-help`;
        const noteId = `${idPrefix}-${name}-note`;
        const describedBy = [
          note === undefined ? undefined : noteId,
          help === undefined ? undefined : helpId,
        ].filter((id) => id !== undefined);
        return (
          <Form.Item
            data-field={name}
            {...(beside === true ? { className: styles.beside } : {})}
            label={heading}
            validateStatus={help === undefined ? '' : 'error'}
            help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
            extra={note === undefined ? undefined : <span id={noteId}>{note}</span>}
          >
            <Checkbox
              ref={field.ref}
              checked={checked ?? field.value === true}
              onChange={(event) => {
                field.onChange(event.target.checked);
              }}
              disabled={disabled === true}
              aria-invalid={help !== undefined}
              aria-describedby={describedBy.join(' ') || undefined}
            >
              {label}
            </Checkbox>
          </Form.Item>
        );
      }}
    />
  );
}
