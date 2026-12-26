import { Checkbox, Flex, Form, theme } from 'antd';
import { type Control, Controller, type FieldPathByValue, type FieldValues } from 'react-hook-form';

import styles from './CheckboxGroupField.module.css';
import type { FailableQuery } from './LoadedContent';
import { LoadFailed } from './LoadFailed';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { useLoadFailure } from '../hooks/useLoadFailure';

interface CheckboxGroupFieldProps<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, string[]>,
> {
  control: Control<Values>;
  name: Name;
  /** Names the group of checkboxes. */
  label: string;
  /** Makes the ids unique on the page, e.g. the form's subject. */
  idPrefix: string;
  options: { value: string; label: string }[];
  extra: string;
  /** Where the options come from, and what says they did not. */
  source: { query: FailableQuery; failedMessage: string };
}

function OptionsFailed({ query, message }: { query: FailableQuery; message: string }) {
  const { token } = theme.useToken();
  const failed = useLoadFailure(query) !== null;
  // Coba lagi leaves with the message once it succeeds.
  const returnFocus = useKeepFocusInPage();
  return (
    failed && (
      <div ref={returnFocus}>
        <LoadFailed message={message} retry={[query]} style={{ marginBlock: token.marginXS }} />
      </div>
    )
  );
}

/**
 * Several choices out of a short list, each a checkbox, so all of them and what is chosen are
 * read without opening anything. A failed save focuses the first.
 */
export function CheckboxGroupField<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, string[]>,
>({
  control,
  name,
  label,
  idPrefix,
  options,
  extra,
  source,
}: CheckboxGroupFieldProps<Values, Name>) {
  const { token } = theme.useToken();
  const helpId = `${idPrefix}-${name}-help`;
  const extraId = `${idPrefix}-${name}-extra`;
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const help = fieldState.error?.message;
        const chosen: string[] = field.value;
        return (
          <Form.Item
            label={label}
            required
            extra={
              <>
                <span id={extraId}>{extra}</span>
                <OptionsFailed query={source.query} message={source.failedMessage} />
              </>
            }
            validateStatus={help === undefined ? '' : 'error'}
            help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
          >
            <Flex
              vertical
              gap={token.marginXXS}
              role="group"
              aria-label={label}
              aria-describedby={help === undefined ? extraId : `${extraId} ${helpId}`}
            >
              {options.map((option, index) => (
                <Checkbox
                  key={option.value}
                  className={styles.option ?? ''}
                  // A failed save focuses the first choice.
                  {...(index === 0 ? { ref: field.ref } : {})}
                  checked={chosen.includes(option.value)}
                  aria-invalid={help !== undefined}
                  onChange={(event) => {
                    field.onChange(
                      event.target.checked
                        ? [...chosen, option.value]
                        : chosen.filter((value) => value !== option.value),
                    );
                  }}
                  onBlur={field.onBlur}
                >
                  {option.label}
                </Checkbox>
              ))}
            </Flex>
          </Form.Item>
        );
      }}
    />
  );
}
