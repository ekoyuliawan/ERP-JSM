import { type ReactElement, useRef } from 'react';
import {
  type ControllerProps,
  type FieldPath,
  type FieldValues,
  useController as useBareController,
  type UseControllerProps,
  type UseControllerReturn,
} from 'react-hook-form';

/** Whether an isian holds nothing: no text, no choice, nothing ticked. */
function holdsNothing(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.trim() === '';
  }
  return value === null || value === undefined || (Array.isArray(value) && value.length === 0);
}

/** The value a change brings, from an input's event or as given, as react-hook-form reads it. */
function valueOf(change: unknown): unknown {
  if (typeof change === 'object' && change !== null && 'target' in change) {
    const { target } = change;
    if (typeof target === 'object' && target !== null && 'value' in target) {
      return target.value;
    }
  }
  return change;
}

/**
 * react-hook-form's useController, except that leaving an isian nothing was ever in does not check
 * it: it is marked as missing only once a save is asked for. One typed wrong, or filled in and then
 * emptied, is checked when left, as before.
 */
export function useController<
  Values extends FieldValues,
  Name extends FieldPath<Values>,
  Submitted = Values,
>(props: UseControllerProps<Values, Name, Submitted>): UseControllerReturn<Values, Name> {
  const controller = useBareController(props);
  const { field } = controller;
  const wasFilled = useRef(false);
  // Read where it is about to change or be left, so what a choice, a default, or the form itself
  // put there counts as much as what was typed.
  const noteFilled = (value: unknown) => {
    wasFilled.current ||= !holdsNothing(value);
  };
  return {
    ...controller,
    field: {
      ...field,
      onChange: (...event: unknown[]) => {
        noteFilled(field.value);
        // What it is given too: a date is committed and left in one go, before the next render.
        noteFilled(valueOf(event[0]));
        field.onChange(...event);
      },
      onBlur: () => {
        noteFilled(field.value);
        if (wasFilled.current) {
          field.onBlur();
        }
      },
    },
  };
}

/** react-hook-form's Controller over the useController above. */
export function Controller<
  Values extends FieldValues,
  Name extends FieldPath<Values>,
  Submitted = Values,
>({ render, ...props }: ControllerProps<Values, Name, Submitted>): ReactElement {
  return render(useController(props));
}
