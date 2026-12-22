import { Form, Select } from 'antd';
import { type Control, Controller, type FieldPathByValue, type FieldValues } from 'react-hook-form';

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectFieldProps<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, string>,
> {
  control: Control<Values>;
  name: Name;
  label: string;
  /** Makes the input's id unique on the page, e.g. the form's subject ("item"). */
  idPrefix: string;
  options: SelectOption[];
  placeholder?: string;
  /** Lets the User clear the choice, which the form holds as ''. */
  allowClear?: boolean;
  extra?: string;
}

/**
 * A searchable select bound to a react-hook-form field holding an id, '' for none. Like
 * TextField, its error (local or from the server) describes the input for assistive
 * technology.
 */
export function SelectField<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, string>,
>({
  control,
  name,
  label,
  idPrefix,
  options,
  placeholder,
  allowClear = false,
  extra,
}: SelectFieldProps<Values, Name>) {
  const id = `${idPrefix}-${name}`;
  const helpId = `${id}-help`;
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const help = fieldState.error?.message;
        return (
          <Form.Item
            label={label}
            htmlFor={id}
            extra={extra}
            validateStatus={help === undefined ? '' : 'error'}
            help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
          >
            <Select
              ref={field.ref}
              id={id}
              placeholder={placeholder}
              allowClear={allowClear}
              showSearch={{ optionFilterProp: 'label' }}
              options={options}
              value={field.value === '' ? undefined : field.value}
              onChange={(value?: string) => {
                field.onChange(value ?? '');
              }}
              onBlur={field.onBlur}
              aria-invalid={help !== undefined}
              aria-describedby={help === undefined ? undefined : helpId}
            />
          </Form.Item>
        );
      }}
    />
  );
}
