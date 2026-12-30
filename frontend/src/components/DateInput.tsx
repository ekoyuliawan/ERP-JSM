import 'dayjs/locale/id';

import { DatePicker, type GetRef } from 'antd';
import dayjs from 'dayjs';
import {
  type ComponentProps,
  createContext,
  type CSSProperties,
  type Ref,
  useContext,
  useMemo,
  useState,
} from 'react';

import { useDraftOver } from '../hooks/useDraftOver';
import { formatDate, isDate, readDate, readMonth, today } from '../lib/dates';
import { shortMonthYear } from '../lib/months';

export interface DateInputProps {
  /** An isian of a month, whose value is the API date of its first day. */
  picker?: 'month';
  /** An API date, empty, or what was typed that is no date. */
  value: string;
  /**
   * Called when what was typed is left or entered, or a day is picked: with the API date, empty,
   * or what was typed when it is no date, for the form or filter to say so.
   */
  onChange: (value: string) => void;
  onBlur?: () => void;
  /** Focuses the input. */
  ref?: Ref<GetRef<typeof DatePicker>>;
  id?: string;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  'aria-required'?: true;
  placeholder?: string;
  style?: CSSProperties;
  /** null leaves out the calendar's mark, where one beside it already says a date goes here. */
  suffix?: null;
  /** Marks the input as wrong where no Form.Item around it does. */
  status?: 'error';
  /** Leaves the input without a line of its own, inside a box that draws one. */
  variant?: 'borderless';
}

interface Typing {
  /** What the input shows in place of the picker's own text. */
  text: string;
  /** Whether the calendar is open. */
  open: boolean;
  type: (text: string) => void;
  /** Takes what is being typed as the value; false when nothing was. */
  accept: () => boolean;
  /** Closes the calendar; false when it was not open. */
  close: () => boolean;
}

const TypingContext = createContext<Typing | null>(null);

// The picker would parse each keystroke and drop what it cannot read. Its input, whose own value
// and onChange are replaced below, shows what the User types instead, and hands it over only when
// the field is left or Enter is pressed.
function TypedInput({ onBlur, onFocus, onKeyDown, ...props }: ComponentProps<'input'>) {
  const typing = useContext(TypingContext);
  if (typing === null) {
    return null;
  }
  return (
    <input
      {...props}
      data-calendar-open={typing.open}
      value={typing.text}
      onChange={(event) => {
        typing.type(event.target.value);
      }}
      // However it is reached, what is typed replaces what it holds.
      onFocus={(event) => {
        event.target.select();
        onFocus?.(event);
      }}
      onBlur={(event) => {
        typing.accept();
        onBlur?.(event);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter') {
          onKeyDown?.(event);
          return;
        }
        // The Enter that accepts a typed date or closes the calendar does nothing else, so it
        // cannot send a dialog.
        const accepted = typing.accept();
        if (typing.close() || accepted) {
          event.preventDefault();
        }
      }}
    />
  );
}

const components = { input: TypedInput };

const day = { read: readDate, show: formatDate, format: 'D MMM YYYY' };
const month = { read: readMonth, show: shortMonthYear, format: 'MMM YYYY' };

/**
 * The isian tanggal of the application, in place of the browser's own: it shows "23 Des 2026"
 * whatever the browser's language, and takes a day picked from its calendar or typed as
 * readDate reads it, or a month with `picker`.
 */
export function DateInput({ value, onChange, picker, ...props }: DateInputProps) {
  const as = picker === 'month' ? month : day;
  const shownAs = isDate(value) ? as.show(value) : value;
  const [open, setOpen] = useState(false);
  // What is being typed, until it is accepted.
  const [typed, setTyped] = useDraftOver(value);
  // The same day has to be the same object, or the picker starts over.
  const picked = useMemo(() => (isDate(value) ? dayjs(value) : null), [value]);
  const typing: Typing = {
    text: typed ?? shownAs,
    open,
    type: setTyped,
    accept: () => {
      if (typed === undefined) {
        return false;
      }
      setTyped(undefined);
      const text = typed.trim();
      const next = text === '' ? '' : (as.read(text, today()) ?? text);
      if (next !== value) {
        onChange(next);
      }
      return true;
    },
    close: () => {
      setOpen(false);
      return open;
    },
  };
  return (
    <TypingContext value={typing}>
      <DatePicker
        {...props}
        components={components}
        // Its button is a stop of the Tab key, which Space, typed for the next isian, would press.
        allowClear={props['aria-required'] !== true}
        open={open}
        onOpenChange={setOpen}
        value={picked}
        {...(picker === undefined ? {} : { picker })}
        // The input shows shownAs; a format of its own as a function would make it read-only.
        format={as.format}
        onChange={(date) => {
          setTyped(undefined);
          const chosen = picker === 'month' ? date?.startOf('month') : date;
          onChange(chosen?.format('YYYY-MM-DD') ?? '');
        }}
        // The calendar leaves the focus in the input: leaving it would accept what was typed, and
        // could turn the month under the pointer. Picking the day already selected changes nothing,
        // yet what was typed is given up: the days are in cells and "Hari ini" is a link.
        panelRender={(panel) => (
          <div
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClickCapture={(event) => {
              if (event.target instanceof Element && event.target.closest('td, a') !== null) {
                setTyped(undefined);
              }
            }}
          >
            {panel}
          </div>
        )}
      />
    </TypingContext>
  );
}
