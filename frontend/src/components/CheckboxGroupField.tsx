import { Checkbox, Flex, Form, Spin, theme, Typography } from 'antd';
import { Fragment } from 'react';
import { type Control, type FieldPathByValue, type FieldValues } from 'react-hook-form';

import { useController } from '../lib/formController';
import styles from './CheckboxGroupField.module.css';
import type { FailableQuery } from './LoadedContent';
import { LoadFailed } from './LoadFailed';
import { useDropUnoffered } from '../hooks/useDropUnoffered';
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
  /** None while they are still to be loaded. `locked` says why a choice cannot be changed. */
  options: { value: string; label: string; locked?: string }[] | undefined;
  extra: string;
  /** Where the options come from, and what says they did not; none for a fixed list. */
  source?: { query: FailableQuery; failedMessage: string };
  /** Whether at least one has to be chosen. */
  required?: boolean;
  /** Said in place of the choices while what they depend on is still to be chosen, or none are. */
  note?: string | undefined;
  /** The choices beside each other, turning to the next line, where they are few and short. */
  inline?: boolean;
}

/** That the choices did not load, with Coba lagi; `first` where it stands in their place. */
export function OptionsFailed({
  query,
  message,
  first = false,
}: {
  query: FailableQuery;
  message: string;
  first?: boolean;
}) {
  const { token } = theme.useToken();
  const failed = useLoadFailure(query) !== null;
  // Coba lagi leaves with the message once it succeeds.
  const returnFocus = useKeepFocusInPage();
  return (
    failed && (
      <div ref={returnFocus}>
        <LoadFailed
          message={message}
          retry={[query]}
          style={{ marginBlock: first ? 0 : token.marginXS }}
        />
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
  required = true,
  note,
  inline = false,
}: CheckboxGroupFieldProps<Values, Name>) {
  const { token } = theme.useToken();
  const { field, fieldState } = useController({ name, control });
  const chosen: string[] = field.value;
  useDropUnoffered(chosen, options, field.onChange);
  const help = fieldState.error?.message;
  const helpId = `${idPrefix}-${name}-help`;
  const extraId = `${idPrefix}-${name}-extra`;
  const firstOpen = options?.findIndex(({ locked }) => locked === undefined);
  return (
    <Form.Item
      label={label}
      required={required}
      extra={
        <>
          <span id={extraId}>{extra}</span>
          {source !== undefined && options !== undefined && (
            <OptionsFailed query={source.query} message={source.failedMessage} />
          )}
        </>
      }
      validateStatus={help === undefined ? '' : 'error'}
      help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
    >
      <Flex
        vertical={!inline}
        wrap={inline}
        gap={inline ? `${String(token.marginXXS)}px ${String(token.margin)}px` : token.marginXXS}
        role="group"
        aria-label={label}
        aria-describedby={help === undefined ? extraId : `${extraId} ${helpId}`}
      >
        {note !== undefined && <Typography.Text type="secondary">{note}</Typography.Text>}
        {/* With no choices to show, why they are missing stands in their place. */}
        {source !== undefined && options === undefined && (
          <OptionsFailed query={source.query} message={source.failedMessage} first />
        )}
        {note === undefined && options === undefined && source?.query.error === null && (
          <Spin size="small" />
        )}
        {options?.map((option, index) => {
          const lockedId = `${idPrefix}-${name}-${option.value}-locked`;
          return (
            <Fragment key={option.value}>
              <Checkbox
                className={styles.option ?? ''}
                // A failed save focuses the first choice that can be changed.
                {...(index === firstOpen ? { ref: field.ref } : {})}
                checked={chosen.includes(option.value)}
                disabled={option.locked !== undefined}
                aria-invalid={help !== undefined}
                aria-describedby={option.locked === undefined ? undefined : lockedId}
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
              {option.locked !== undefined && (
                <Typography.Text
                  id={lockedId}
                  type="secondary"
                  style={{ marginInlineStart: token.marginLG }}
                >
                  {option.locked}
                </Typography.Text>
              )}
            </Fragment>
          );
        })}
      </Flex>
    </Form.Item>
  );
}
