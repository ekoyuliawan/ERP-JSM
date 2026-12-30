import { Form, Input } from 'antd';
import { useRef } from 'react';
import { flushSync } from 'react-dom';
import type { Control, FieldPath, FieldValues } from 'react-hook-form';

import { useLeftAfterTyping } from '../hooks/useLeftAfterTyping';

import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { NumberInput } from './DocumentFormFields';

interface PickAmountProps<Values extends FieldValues, Name extends FieldPath<Values>> {
  control: Control<Values>;
  /** The field of the row's line; none while the row is not picked. */
  name: Name | undefined;
  idPrefix: string;
  /** The column's name, said with the row. */
  label: string;
  /** The row, counted from 1. */
  no: number;
  required?: boolean;
  minorUnit: number;
  /** A row that cannot be picked takes no amount. */
  disabled?: boolean;
  /** Picks the row with what was typed. */
  onStart: (typed: string) => void;
  /** Called when the User changes what it holds, not when the form fills it in. */
  onTyped?: (() => void) | undefined;
  /** Called as the row's isian is left after the User changed it. */
  onLeft?: (() => void) | undefined;
}

/** An amount of a row that is picked, or one that picks its row once something is typed in it. */
export function PickAmount<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  no,
  required = false,
  minorUnit,
  disabled = false,
  onStart,
  onTyped,
  onLeft,
}: PickAmountProps<Values, Name>) {
  // Also what was typed to pick the row, though the line's isian that is left is another.
  const left = useLeftAfterTyping(onLeft);
  // Stays while the isian in it is drawn anew with the line.
  const box = useRef<HTMLDivElement>(null);
  const zero = formatAmount('0', minorUnit);
  return (
    <div ref={box}>
      {name === undefined ? (
        <Form.Item>
          <Input
            aria-label={messages.documentForm.inLine(label, no)}
            placeholder={zero}
            inputMode="decimal"
            style={{ width: '100%', textAlign: 'right' }}
            value=""
            disabled={disabled}
            onChange={(event) => {
              const typed = event.target.value;
              // Told first, so nothing that fills the line in writes over what was typed.
              flushSync(() => {
                left.onTyped();
                onTyped?.();
                onStart(typed);
              });
              // The typing goes on in the line's own isian.
              const input = box.current?.querySelector('input');
              input?.focus();
              input?.setSelectionRange(input.value.length, input.value.length);
            }}
          />
        </Form.Item>
      ) : (
        <NumberInput
          key={name}
          control={control}
          idPrefix={idPrefix}
          name={name}
          label={label}
          line={no}
          required={required}
          width="100%"
          format={(amount) => formatAmount(amount, minorUnit)}
          placeholder={zero}
          onTyped={() => {
            left.onTyped();
            onTyped?.();
          }}
          onLeft={left.onLeft}
        />
      )}
    </div>
  );
}
