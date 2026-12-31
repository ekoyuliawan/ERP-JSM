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

type Side = 'start' | 'end' | 'beside';

/** How wide the panel of a Catatan alone opens (FoldedFields.module.css). */
const notesWidth = '--ant-notes-width';

/**
 * Which side of its button `panel` opens to. Under it, towards where the window has more room. A
 * Catatan alone whose button has wrapped to a row of its own opens beside it instead: nothing of the
 * head stands after the button, while what stands under that row, such as the taxes of a Uang Muka
 * Vendor at 1024px, would be covered (#697).
 */
function sideOf(panel: HTMLElement): Side {
  const place = panel.parentElement;
  const first = panel.closest('form')?.querySelector('[data-header-fields] > *');
  if (place === null) {
    return 'start';
  }
  const { left, right, top } = place.getBoundingClientRect();
  const before = first?.getBoundingClientRect();
  const startsItsRow =
    before !== undefined && Math.abs(before.left - left) < 1 && top >= before.bottom;
  if (
    startsItsRow &&
    panel.querySelector('[data-header-fields]') === null &&
    window.innerWidth - right > parseFloat(getComputedStyle(panel).getPropertyValue(notesWidth))
  ) {
    return 'beside';
  }
  return window.innerWidth - left >= right ? 'start' : 'end';
}

/**
 * Fields of a form folded behind a button. They stay on the page while folded, and open under the
 * button once one has the focus: Enter and Tab reach them as any other, so does a refused save, and
 * nothing on the form moves.
 */
export function FoldedFields({ label, icon, isFilled, isInvalid, children }: FoldedFieldsProps) {
  // Which way it opens, so that it stays inside the window.
  const [opens, setOpens] = useState<Side | null>(null);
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
        onFocus={(event) => {
          setOpens(sideOf(event.currentTarget));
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
