import { Form } from 'antd';
import type { ReactNode } from 'react';
import {
  type Control,
  Controller,
  type FieldPath,
  type FieldValues,
  type RefCallBack,
} from 'react-hook-form';

export interface BoundField<Name extends string> {
  name: Name;
  value: string;
  /** Takes an input change event or the new value, as react-hook-form does. */
  onChange: (eventOrValue: unknown) => void;
  onBlur: () => void;
  /** Goes on the input, so a save that fails on the field can focus it. */
  ref: RefCallBack;
}

interface FormFieldProps<Values extends FieldValues, Name extends FieldPath<Values>> {
  control: Control<Values>;
  name: Name;
  /** Makes the help's id unique on the page, e.g. the form's subject ("sales-invoice"). */
  idPrefix: string;
  label?: string;
  id?: string;
  /** Marks the label and tells the input it has to be filled in. */
  required?: boolean;
  /** What is said under the input beside its error. */
  extra?: ReactNode;
  children: (
    field: BoundField<Name>,
    describedBy: {
      'aria-invalid': boolean;
      'aria-describedby'?: string;
      'aria-required'?: true;
    },
  ) => ReactNode;
}

/**
 * A form field whose error (local or from the server) is linked to its input with
 * aria-describedby, as TextField does for plain text. It renders any input, e.g. a line's
 * Select or amount, through children.
 */
export function FormField<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  id,
  required = false,
  extra,
  children,
}: FormFieldProps<Values, Name>) {
  const helpId = `${idPrefix}-${name.replaceAll('.', '-')}-help`;
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const help = fieldState.error?.message;
        const value = typeof field.value === 'string' ? field.value : '';
        return (
          <Form.Item
            {...(label === undefined ? {} : { label })}
            required={required}
            {...(id === undefined ? {} : { htmlFor: id })}
            validateStatus={help === undefined ? '' : 'error'}
            help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
            extra={extra}
          >
            {children(
              { name, value, onChange: field.onChange, onBlur: field.onBlur, ref: field.ref },
              {
                ...(help === undefined
                  ? { 'aria-invalid': false }
                  : { 'aria-invalid': true, 'aria-describedby': helpId }),
                ...(required ? { 'aria-required': true as const } : {}),
              },
            )}
          </Form.Item>
        );
      }}
    />
  );
}
