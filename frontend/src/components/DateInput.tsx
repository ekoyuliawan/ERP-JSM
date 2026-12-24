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

import { formatDate, isDate, readDate, today } from '../lib/dates';

export interface DateInputProps {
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
  placeholder?: string;
  style?: CSSProperties;
}

interface Typing {
  /** What the input shows in place of the picker's own text. */
  text: string;
  type: (text: string) => void;
  /** Takes what is being typed as the value; false when nothing was. */
  accept: () => boolean;
  close: () => void;
}

const TypingContext = createContext<Typing | null>(null);

// The picker would parse each keystroke and drop what it cannot read. Its input, whose own value
// and onChange are replaced below, shows what the User types instead, and hands it over only when
// the field is left or Enter is pressed.
function TypedInput({ onBlur, onKeyDown, ...props }: ComponentProps<'input'>) {
  const typing = useContext(TypingContext);
  if (typing === null) {
    return null;
  }
  return (
    <input
      {...props}
      value={typing.text}
      onChange={(event) => {
        typing.type(event.target.value);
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
        // The Enter that accepts a typed date does nothing else, so it cannot send a dialog.
        if (typing.accept()) {
          event.preventDefault();
        }
        typing.close();
      }}
    />
  );
}

const components = { input: TypedInput };

function shownAs(value: string): string {
  return isDate(value) ? formatDate(value) : value;
}

/**
 * The isian tanggal of the application, in place of the browser's own: it shows "23 Des 2026"
 * whatever the browser's language, and takes a day picked from its calendar or typed as
 * readDate reads it.
 */
export function DateInput({ value, onChange, ...props }: DateInputProps) {
  const [open, setOpen] = useState(false);
  // What is being typed over `of`, the value it started from; dropped once that changes.
  const [draft, setDraft] = useState<{ text: string; of: string }>();
  const typed = draft?.of === value ? draft.text : undefined;
  // The same day has to be the same object, or the picker starts over.
  const day = useMemo(() => (isDate(value) ? dayjs(value) : null), [value]);
  const typing: Typing = {
    text: typed ?? shownAs(value),
    type: (text) => {
      setDraft({ text, of: value });
    },
    accept: () => {
      if (typed === undefined) {
        return false;
      }
      setDraft(undefined);
      const text = typed.trim();
      const next = text === '' ? '' : (readDate(text, today()) ?? text);
      if (next !== value) {
        onChange(next);
      }
      return true;
    },
    close: () => {
      setOpen(false);
    },
  };
  return (
    <TypingContext value={typing}>
      <DatePicker
        {...props}
        components={components}
        open={open}
        onOpenChange={setOpen}
        value={day}
        // The input shows shownAs; a format of its own as a function would make it read-only.
        format="D MMM YYYY"
        onChange={(date) => {
          setDraft(undefined);
          onChange(date === null ? '' : date.format('YYYY-MM-DD'));
        }}
      />
    </TypingContext>
  );
}
