import { Button } from 'antd';
import { type ReactNode, useCallback, useRef, useState } from 'react';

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
  if (place === null) {
    return 'start';
  }
  const { left, right, top } = place.getBoundingClientRect();
  const before = place.previousElementSibling?.getBoundingClientRect();
  if (
    before !== undefined &&
    top >= before.bottom &&
    panel.querySelector('[data-header-fields]') === null &&
    window.innerWidth - right > parseFloat(getComputedStyle(panel).getPropertyValue(notesWidth))
  ) {
    return 'beside';
  }
  return window.innerWidth - left >= right ? 'start' : 'end';
}

/**
 * How far below the top of its button `panel` has to open to clear what is wrong on the row of that
 * button, which it would otherwise lie over; undefined where nothing is.
 */
function clearOf(panel: HTMLElement): number | undefined {
  const place = panel.parentElement;
  const head = place?.closest('[data-header-fields]');
  if (place === null || head === null || head === undefined) {
    return undefined;
  }
  const { top, bottom } = place.getBoundingClientRect();
  const ends = [...head.querySelectorAll('.ant-form-item-explain-error, [data-field-error]')]
    // Not one on its way out, which is still there while it shrinks.
    .filter((message) => !panel.contains(message) && message.closest('[class*="-leave"]') === null)
    .map((message) => message.getBoundingClientRect())
    // Those that start under an isian of that row, not of a row further down.
    .filter((box) => box.top >= top && box.top <= bottom + box.height)
    .map((box) => box.bottom);
  return ends.length === 0 ? undefined : Math.max(...ends) - top;
}

/**
 * Fields of a form folded behind a button. They stay on the page while folded, and open by the
 * button once one has the focus: Enter and Tab reach them as any other, so does a refused save, and
 * nothing on the form moves.
 */
export function FoldedFields({ label, icon, isFilled, isInvalid, children }: FoldedFieldsProps) {
  // Which way it opens, so that it stays inside the window.
  const [opens, setOpens] = useState<Side | null>(null);
  const [below, setBelow] = useState<number>();
  // A message may come or go while the panel is open, as the one of the isian just left does.
  const follow = useCallback((panel: HTMLDivElement) => {
    const head = panel.closest('[data-header-fields]');
    const observer = new MutationObserver(() => {
      if (panel.hasAttribute('data-opens')) {
        setBelow(clearOf(panel));
      }
    });
    if (head !== null) {
      // A class changes as the motion of a message ends.
      observer.observe(head, { subtree: true, childList: true, attributeFilter: ['class'] });
    }
    return () => {
      observer.disconnect();
    };
  }, []);
  const place = useRef<HTMLDivElement | null>(null);
  const placed = useCallback((element: HTMLDivElement | null) => {
    place.current = element;
    // Its form, which has a box where the fields beside it share that of the Termin.
    const form = element?.closest('form');
    if (element === null || form === null || form === undefined) {
      return undefined;
    }
    // On a line of its own it has no name of a field to stand level with (#780).
    const watch = new ResizeObserver(() => {
      const before = element.previousElementSibling?.getBoundingClientRect();
      element.toggleAttribute(
        'data-alone',
        before !== undefined && element.getBoundingClientRect().top >= before.bottom,
      );
    });
    watch.observe(form);
    return () => {
      watch.disconnect();
    };
  }, []);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className={styles.place} ref={placed}>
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
        ref={follow}
        className={styles.panel}
        data-opens={opens}
        // Beside its button it is over no message of the row.
        style={
          opens === null || opens === 'beside' || below === undefined
            ? undefined
            : { top: `calc(${String(below)}px + var(--ant-margin-xxs))` }
        }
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
          setBelow(clearOf(event.currentTarget));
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
