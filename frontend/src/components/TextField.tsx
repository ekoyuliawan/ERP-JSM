import { Form, Input } from 'antd';
import type { ReactNode } from 'react';
import {
  type Control,
  type FieldPath,
  type FieldPathByValue,
  type FieldValues,
} from 'react-hook-form';

import { Controller } from '../lib/formController';
import { FoldedTextArea } from './FoldedTextArea';
import { PaperValue } from './PaperValue';

interface TextFieldProps<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, string>,
> {
  control: Control<Values>;
  name: Name;
  label: string;
  /** Makes the input's id unique on the page, e.g. the form's subject ("company", "account"). */
  idPrefix: string;
  /** Folded: one line of it until it is typed in, on a form where nothing may move under it. */
  multiline?: boolean | 'folded';
  /** The least lines a multiline one shows. */
  rows?: number;
  /** Marks the label and tells the input it has to be filled in. */
  required?: boolean;
  /** What stands in the input while it is empty, such as that it may stay so for now. */
  placeholder?: string;
  /** Said under the input, whether or not it has an error. */
  extra?: ReactNode;
  /**
   * Fields checked again when this one changes: those showing an error of a rule that reads it,
   * which would otherwise stay after the User has put it right.
   */
  revalidates?: readonly FieldPath<Values>[] | undefined;
}

/**
 * A text input bound to a react-hook-form field. Its error (local or from the server) is
 * linked to the input with aria-describedby, so assistive technology (and the tests) read
 * it as that field's description.
 */
export function TextField<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, string>,
>({
  control,
  name,
  label,
  idPrefix,
  multiline = false,
  rows,
  required = false,
  placeholder,
  extra,
  revalidates,
}: TextFieldProps<Values, Name>) {
  const id = `${idPrefix}-${name}`;
  const helpId = `${id}-help`;
  return (
    <Controller
      name={name}
      control={control}
      {...(revalidates !== undefined && { rules: { deps: [...revalidates] } })}
      render={({ field, fieldState }) => {
        const help = fieldState.error?.message;
        const inputProps = {
          ...field,
          id,
          'aria-invalid': help !== undefined,
          'aria-describedby': help === undefined ? undefined : helpId,
          ...(required ? { 'aria-required': true } : {}),
          ...(placeholder !== undefined && { placeholder }),
        };
        return (
          <Form.Item
            data-field={name}
            label={label}
            htmlFor={id}
            required={required}
            extra={extra}
            validateStatus={help === undefined ? '' : 'error'}
            help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
          >
            {multiline === 'folded' ? (
              <FoldedTextArea {...inputProps} />
            ) : multiline ? (
              <Input.TextArea
                {...inputProps}
                autoSize={rows === undefined ? true : { minRows: rows }}
              />
            ) : (
              <Input {...inputProps} />
            )}
            <PaperValue value={field.value} />
          </Form.Item>
        );
      }}
    />
  );
}
