import { Form } from 'antd';
import { type ReactNode, useContext, useState } from 'react';
import { type Control, type FieldPath, type FieldValues, type RefCallBack } from 'react-hook-form';

import { Controller } from '../lib/formController';
import { CopyAbove, InGrid } from '../lib/lineCells';
import { withCommand } from '../lib/shortcuts';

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
  /** What the error reads as under the input, where the whole of it does not fit. */
  says?: ((message: string, value: string) => string) | undefined;
  /**
   * What is said of a value nothing is wrong with, but that will not go through later. It is said
   * on one line, and keeps neither the input nor a save from going on.
   */
  warns?: ((value: string) => string | undefined) | undefined;
  /** In a line grid: called once the field took what the cell above holds. */
  onCopied?: ((value: string) => void) | undefined;
  /**
   * In a line grid: Ctrl D brings nothing here from the cell above, as in a field that names what
   * no other line may.
   */
  ownOnly?: boolean;
  children: (
    field: BoundField<Name>,
    describedBy: {
      'aria-invalid': boolean;
      'aria-describedby'?: string;
      'aria-required'?: true;
    },
    /** A cell of a line grid left wrong: it says so in a word, as its message shows on focus. */
    isLeftWrong: boolean,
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
  says,
  warns,
  onCopied,
  ownOnly = false,
  children,
}: FormFieldProps<Values, Name>) {
  const inGrid = useContext(InGrid);
  const copyAbove = useContext(CopyAbove);
  const [isInUse, setInUse] = useState(false);
  const helpId = `${idPrefix}-${name.replaceAll('.', '-')}-help`;
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const wrong = fieldState.error?.message;
        const value = typeof field.value === 'string' ? field.value : '';
        const warning = warns?.(value);
        const error = wrong === undefined || says === undefined ? wrong : says(wrong, value);
        const help = error ?? warning;
        const drawn = children(
          { name, value, onChange: field.onChange, onBlur: field.onBlur, ref: field.ref },
          {
            'aria-invalid': error !== undefined,
            ...(help === undefined ? {} : { 'aria-describedby': helpId }),
            ...(required ? { 'aria-required': true as const } : {}),
          },
          inGrid && error !== undefined && !isInUse,
        );
        return (
          <Form.Item
            data-field={name}
            {...(label === undefined ? {} : { label })}
            required={required}
            {...(id === undefined ? {} : { htmlFor: id })}
            validateStatus={error !== undefined ? 'error' : help === undefined ? '' : 'warning'}
            // Styled to stay on its one line (HeaderFields).
            {...(help !== undefined && help === warning && { 'data-one-line': true })}
            help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
            extra={extra}
          >
            {inGrid ? (
              <div
                role="none"
                onFocus={() => {
                  setInUse(true);
                }}
                onBlur={() => {
                  setInUse(false);
                }}
                onKeyDown={(event) => {
                  if (!ownOnly && withCommand(event) && event.key.toLowerCase() === 'd') {
                    copyAbove(name, (copied) => {
                      field.onChange(copied);
                      onCopied?.(copied);
                    });
                  }
                }}
              >
                {drawn}
              </div>
            ) : (
              drawn
            )}
          </Form.Item>
        );
      }}
    />
  );
}
