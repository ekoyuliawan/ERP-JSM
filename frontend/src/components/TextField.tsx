import { Form, Input } from 'antd';
import {
  type Control,
  Controller,
  type FieldPath,
  type FieldPathByValue,
  type FieldValues,
} from 'react-hook-form';

import { fold, unfold } from '../lib/foldedText';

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
  /** Marks the label and tells the input it has to be filled in. */
  required?: boolean;
  /** Said under the input, whether or not it has an error. */
  extra?: string | undefined;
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
  required = false,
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
        };
        return (
          <Form.Item
            label={label}
            htmlFor={id}
            required={required}
            extra={extra}
            validateStatus={help === undefined ? '' : 'error'}
            help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
          >
            {multiline === 'folded' ? (
              <Input.TextArea
                {...inputProps}
                rows={1}
                title={field.value}
                onFocus={(event) => {
                  unfold(event.currentTarget);
                }}
                onInput={(event) => {
                  unfold(event.currentTarget);
                }}
                onBlur={(event) => {
                  fold(event.currentTarget);
                  field.onBlur();
                }}
              />
            ) : multiline ? (
              <Input.TextArea {...inputProps} autoSize />
            ) : (
              <Input {...inputProps} />
            )}
          </Form.Item>
        );
      }}
    />
  );
}
