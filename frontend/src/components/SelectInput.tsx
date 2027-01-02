import { type GetRef, Select } from 'antd';
import { type ComponentProps, type Ref, useId, useImperativeHandle, useRef } from 'react';

import { messages } from '../lib/messages';
import { byWordStart } from '../lib/searchOrder';
import { PaperValue } from './PaperValue';

export interface SelectChoice<Value> {
  value: Value;
  label: string;
}

/** What a caller's ref holds. It outlives the Select, and does nothing once that has gone. */
export interface SelectHandle {
  focus: (options?: FocusOptions) => void;
  blur: () => void;
  readonly nativeElement: HTMLElement | undefined;
}

interface SelectInputProps<Value> extends Omit<
  ComponentProps<typeof Select<Value>>,
  'defaultValue' | 'mode' | 'onChange' | 'options' | 'placeholder' | 'ref' | 'value'
> {
  /**
   * react-hook-form focuses through a timer, so it may call this after the form is gone, where
   * the Select's own ref throws.
   */
  ref?: Ref<SelectHandle> | undefined;
  /** Always given, so what is said follows what is shown; null or undefined while none is chosen. */
  value: Value | null | undefined;
  options: SelectChoice<Value>[];
  placeholder?: string | undefined;
  /**
   * In a cell of a line grid that is wrong: says so in a word while nothing is chosen. The word is
   * not read out, as the message that describes the cell is.
   */
  isWrong?: boolean;
  /** What it takes is read from the value and options, not from here. */
  onChange?: (value: NoInfer<Value>) => void;
}

/**
 * The Ant Design Select that says what it holds. AntD draws the chosen label, or the placeholder,
 * beside an input that stays empty and is not tied to it, so a screen reader hears no value. Here
 * the same words describe the input, ahead of the caller's own description such as its error.
 *
 * They are written apart from what AntD draws: its box for the value holds the input too, and a
 * label wrapped to carry an id makes AntD announce the raw value, such as an id, instead. They
 * are the alt of a hidden image, which describes the input without being on the page a second
 * time as text or as the label of anything.
 *
 * A value that is not among the options, such as an id from the URL that names nothing, is written as
 * unknown, or as still loading while the options are: AntD would write the value itself.
 *
 * What a search finds stands in the order of byWordStart, so that Enter takes the choice meant.
 */
export function SelectInput<Value extends string | number = string>({
  'aria-describedby': describedBy,
  labelRender,
  ref,
  isWrong = false,
  showSearch,
  ...props
}: SelectInputProps<Value>) {
  const { value, options, placeholder } = props;
  const valueId = useId();
  const select = useRef<GetRef<typeof Select>>(null);
  useImperativeHandle(
    ref,
    () => ({
      focus: (focusOptions) => select.current?.focus(focusOptions),
      blur: () => select.current?.blur(),
      get nativeElement() {
        return select.current?.nativeElement;
      },
    }),
    [],
  );
  // A placeholder that only repeats the name, such as "Akun" in "Akun baris 1", would be heard as
  // a choice already made.
  const repeated = placeholder !== undefined && props['aria-label']?.startsWith(placeholder);
  const empty = repeated === true ? undefined : placeholder;
  const unlisted = props.loading === true ? messages.loadingChoice : messages.unknownChoice;
  const said =
    value === null || value === undefined
      ? empty
      : (options.find((option) => option.value === value)?.label ?? unlisted);
  const ids = [said === undefined ? undefined : valueId, describedBy].filter(Boolean).join(' ');
  return (
    <>
      <Select<Value>
        {...props}
        {...(showSearch !== undefined && {
          showSearch:
            typeof showSearch === 'object'
              ? { filterSort: byWordStart, ...showSearch }
              : showSearch,
        })}
        {...(isWrong && { placeholder: messages.documentForm.wrongUnchosen })}
        ref={select}
        // Null, not undefined, which would leave AntD to hold the choice itself.
        value={value ?? null}
        aria-describedby={ids === '' ? undefined : ids}
        // Text, not an element, for the reason above.
        labelRender={
          labelRender ??
          ((chosen) =>
            options.some((option) => option.value === chosen.value) ? chosen.label : unlisted)
        }
      />
      <PaperValue
        className={props.className}
        value={value === null || value === undefined ? '' : (said ?? '')}
      />
      {said !== undefined && <img id={valueId} hidden alt={said} />}
    </>
  );
}
