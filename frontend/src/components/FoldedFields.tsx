import { Button } from 'antd';
import { type ReactNode, useRef, useState } from 'react';

import { messages } from '../lib/messages';
import styles from './FoldedFields.module.css';

interface FoldedFieldsProps {
  label: string;
  icon: ReactNode;
  /** Whether one of them holds something, which the button says. */
  isFilled: boolean;
  /** Whether one of them is wrong, which the button says. */
  isInvalid: boolean;
  children: ReactNode;
}

/**
 * Fields of a form folded behind a button. They stay on the page while folded, and open beside the
 * button once one has the focus: Enter and Tab reach them as any other, so does a refused save, and
 * nothing on the form moves.
 */
export function FoldedFields({ label, icon, isFilled, isInvalid, children }: FoldedFieldsProps) {
  // Which way it opens, so that it stays inside the window.
  const [opens, setOpens] = useState<'start' | 'end' | null>(null);
  const place = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className={styles.place} ref={place}>
      <Button
        ref={button}
        danger={isInvalid}
        icon={icon}
        aria-expanded={opens !== null}
        // The isian it opens are the stops of Tab.
        tabIndex={-1}
        // Pressed, it would take the focus from the isian, which folds it, and then open it anew.
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={() => {
          if (opens === null) {
            place.current?.querySelector<HTMLElement>('input, textarea')?.focus();
          } else {
            button.current?.focus();
          }
        }}
      >
        {label}
        {isFilled && (
          <span
            role="img"
            aria-label={messages.documentForm.notesFilled}
            className={styles.filled}
          />
        )}
      </Button>
      <div
        className={styles.panel}
        data-opens={opens}
        // A click on a name or on the room between two isian would take the focus out, and fold
        // them away under the pointer.
        onMouseDown={(event) => {
          const { target } = event;
          if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
            event.preventDefault();
          }
        }}
        onFocus={() => {
          const { left = 0, right = 0 } = place.current?.getBoundingClientRect() ?? {};
          setOpens(window.innerWidth - left >= right ? 'start' : 'end');
        }}
        onBlur={(event) => {
          // From one of its isian to the next it stays open.
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setOpens(null);
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
