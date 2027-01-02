import { Button, type ButtonProps, Popover } from 'antd';
import { type FocusEvent, type ReactNode, useRef, useState } from 'react';

import { useFocusOnOpen } from '../hooks/useFocusOnOpen';
import styles from './PanelButton.module.css';

interface PanelButtonProps extends Pick<
  ButtonProps,
  'icon' | 'type' | 'size' | 'children' | 'id' | 'className'
> {
  /** Names the panel, and the button when it shows no words or needs more of them. */
  label: string;
  buttonLabel?: string;
  /** Its isian, the first of which takes the focus. */
  panel: ReactNode;
}

/**
 * A button that opens a small panel of isian under it, without holding up the page: Esc closes it
 * and gives the focus back, and so does going on to another part of the page.
 */
export function PanelButton({ label, buttonLabel, panel, children, ...button }: PanelButtonProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const place = useRef<HTMLSpanElement>(null);
  const first = useFocusOnOpen();
  const change = (next: boolean) => {
    first.onOpenChange(next);
    setOpen(next);
    if (!next && place.current?.contains(document.activeElement) === true) {
      trigger.current?.focus();
    }
  };
  const leave = ({ relatedTarget }: FocusEvent) => {
    // A calendar or a list of choices opened from the panel stands outside the page.
    if (
      relatedTarget instanceof HTMLElement &&
      relatedTarget.closest('main') !== null &&
      place.current?.contains(relatedTarget) === false
    ) {
      setOpen(false);
    }
  };
  return (
    <span ref={place} className={styles.place} onBlur={leave}>
      <Popover
        trigger="click"
        placement="bottomRight"
        arrow={false}
        destroyOnHidden
        open={open}
        onOpenChange={change}
        // Beside its button, so Tab goes on from the one into the other.
        getPopupContainer={(node) => node.parentElement ?? document.body}
        content={
          <div
            ref={(element) => {
              first.ref(
                element?.querySelector<HTMLElement>('input:not(:disabled), button') ?? null,
              );
            }}
            role="dialog"
            aria-label={label}
            className={styles.panel}
          >
            {panel}
          </div>
        }
      >
        <Button
          {...button}
          ref={trigger}
          aria-label={buttonLabel}
          title={children === undefined ? label : undefined}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          {children}
        </Button>
      </Popover>
    </span>
  );
}
