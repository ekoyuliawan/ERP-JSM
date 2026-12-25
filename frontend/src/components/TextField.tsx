import { Form, Input } from 'antd';
import { type Control, Controller, type FieldPathByValue, type FieldValues } from 'react-hook-form';

interface TextFieldProps<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, string>,
> {
  control: Control<Values>;
  name: Name;
  label: string;
  /** Makes the input's id unique on the page, e.g. the form's subject ("company", "account"). */
  idPrefix: string;
  multiline?: boolean;
  /** Marks the label and tells the input it has to be filled in. */
  required?: boolean;
  /** Said under the input, whether or not it has an error. */
  extra?: string | undefined;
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
}: TextFieldProps<Values, Name>) {
  const id = `${idPrefix}-${name}`;
  const helpId = `${id}-help`;
  return (
    <Controller
      name={name}
      control={control}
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
            {multiline ? <Input.TextArea {...inputProps} autoSize /> : <Input {...inputProps} />}
          </Form.Item>
        );
      }}
    />
  );
}
