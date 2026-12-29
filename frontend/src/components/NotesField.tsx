import { NoteIcon } from '@phosphor-icons/react/dist/csr/Note';
import { Button } from 'antd';
import { useRef, useState } from 'react';
import {
  type Control,
  type FieldPathByValue,
  type FieldValues,
  useController,
} from 'react-hook-form';

import { messages } from '../lib/messages';
import styles from './NotesField.module.css';
import { TextField } from './TextField';

const text = messages.documentForm;

interface NotesFieldProps<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, string>,
> {
  control: Control<Values>;
  name: Name;
  idPrefix: string;
  label: string;
}

/**
 * The Catatan of a document, folded behind a button that marks whether it holds something. The
 * isian stays on the page while it is folded, and opens over what is under it once it has the
 * focus: Enter and Tab reach it as any other, and nothing on the form moves.
 */
export function NotesField<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, string>,
>({ control, name, idPrefix, label }: NotesFieldProps<Values, Name>) {
  const { field, fieldState } = useController({ control, name });
  const held: unknown = field.value;
  // Which way it opens, so that it stays inside the window.
  const [opens, setOpens] = useState<'start' | 'end' | null>(null);
  const place = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const filled = typeof held === 'string' && held.trim() !== '';
  return (
    <div className={styles.place} ref={place}>
      <Button
        ref={button}
        danger={fieldState.invalid}
        icon={<NoteIcon aria-hidden />}
        aria-expanded={opens !== null}
        // The isian it opens is the stop of Tab.
        tabIndex={-1}
        // Pressed, it would take the focus from the isian, which folds it, and then open it anew.
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={() => {
          if (opens === null) {
            place.current?.querySelector('textarea')?.focus();
          } else {
            button.current?.focus();
          }
        }}
      >
        {label}
        {filled && <span role="img" aria-label={text.notesFilled} className={styles.filled} />}
      </Button>
      <div
        className={styles.panel}
        data-opens={opens}
        onFocus={() => {
          const { left = 0, right = 0 } = place.current?.getBoundingClientRect() ?? {};
          setOpens(window.innerWidth - left >= right ? 'start' : 'end');
        }}
        onBlur={() => {
          setOpens(null);
        }}
      >
        <TextField control={control} idPrefix={idPrefix} name={name} label={label} multiline />
      </div>
    </div>
  );
}
