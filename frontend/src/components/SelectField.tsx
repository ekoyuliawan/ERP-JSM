import { Form, theme } from 'antd';
import { type Control, type FieldPathByValue, type FieldValues } from 'react-hook-form';

import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { Controller } from '../lib/formController';
import { LoadFailed } from './LoadFailed';
import type { FailableQuery } from './LoadedContent';
import { type SelectChoice, SelectInput } from './SelectInput';

export type SelectOption = SelectChoice<string>;

/** Where options that come from the server come from. */
export interface OptionsSource {
  query: FailableQuery;
  /**
   * Written under the input with Coba lagi when the load fails; none when another field of the
   * same query writes it.
   */
  failedMessage?: string;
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
  /** Marks the label and tells the input it has to be filled in. */
  required?: boolean;
  /** The input stays while the options load or after they fail, showing what it holds. */
  source?: OptionsSource;
}

function OptionsFailed({
  query,
  message,
  inputId,
}: {
  query: FailableQuery;
  message: string;
  inputId: string;
}) {
  const { token } = theme.useToken();
  const failed = useLoadFailure(query) !== null;
  // Coba lagi leaves with the message once it succeeds: the User goes on to choose.
  const returnToInput = useKeepFocusInPage(inputId);
  return (
    failed && (
      <div ref={returnToInput}>
        <LoadFailed message={message} retry={[query]} style={{ marginBlock: token.marginXS }} />
      </div>
    )
  );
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
  required = false,
  source,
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
            data-field={name}
            label={label}
            htmlFor={id}
            required={required}
            extra={
              source?.failedMessage === undefined ? (
                extra
              ) : (
                <>
                  {extra}
                  <OptionsFailed query={source.query} message={source.failedMessage} inputId={id} />
                </>
              )
            }
            validateStatus={help === undefined ? '' : 'error'}
            help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
          >
            <SelectInput
              ref={field.ref}
              id={id}
              placeholder={placeholder}
              allowClear={allowClear}
              showSearch={{ optionFilterProp: 'label' }}
              options={options}
              loading={source?.query.isFetching ?? false}
              aria-busy={source?.query.isFetching ?? false}
              // Choices that have not arrived are not an empty list.
              {...(source !== undefined && source.query.data === undefined
                ? { notFoundContent: null }
                : {})}
              value={field.value === '' ? undefined : field.value}
              onChange={(value?: string) => {
                field.onChange(value ?? '');
              }}
              onBlur={field.onBlur}
              aria-invalid={help !== undefined}
              aria-describedby={help === undefined ? undefined : helpId}
              {...(required ? { 'aria-required': true } : {})}
            />
          </Form.Item>
        );
      }}
    />
  );
}
