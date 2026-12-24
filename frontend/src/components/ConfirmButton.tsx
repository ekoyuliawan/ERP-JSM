import { Button, type ButtonProps, Popconfirm } from 'antd';
import { type KeyboardEvent, type RefAttributes, useRef } from 'react';

import { useFocusOnOpen } from '../hooks/useFocusOnOpen';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';

interface ConfirmButtonProps extends Pick<
  ButtonProps,
  'children' | 'danger' | 'disabled' | 'loading' | 'size' | 'type'
> {
  /** The question, and what saying yes to it does. */
  title: string;
  description?: string | undefined;
  confirmLabel: string;
  cancelLabel: string;
  /** Sends the action. The question stays open, its button busy, until this settles. */
  onConfirm: () => Promise<unknown>;
}

/**
 * A button that asks before it acts. Batal takes the focus on every opening, so the keyboard
 * reaches the question and a second Enter does not act. However the question closes, the focus
 * goes back to the button, or to the page's content once the button leaves it; a page that says
 * how the action went moves the focus on to that message. A rejected action is the page's to
 * show.
 */
export function ConfirmButton({
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  danger,
  children,
  ...button
}: ConfirmButtonProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const keepFocus = useKeepFocusInPage();
  const cancel = useFocusOnOpen();

  const focusTrigger = () => {
    trigger.current?.focus();
  };
  const focusTriggerOnEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      focusTrigger();
    }
  };
  const cancelProps: ButtonProps & RefAttributes<HTMLButtonElement> = {
    ref: cancel.ref,
    onKeyDown: focusTriggerOnEscape,
  };
  const confirm = async () => {
    try {
      await onConfirm();
    } catch {
      // The page shows why.
    }
    focusTrigger();
  };

  return (
    // Popconfirm takes the button's ref over, so what keeps the focus in the page sits around it.
    <span ref={keepFocus} style={{ display: 'contents' }}>
      <Popconfirm
        title={title}
        description={description}
        okText={confirmLabel}
        cancelText={cancelLabel}
        disabled={button.disabled === true}
        // AntD keeps the popup open and its button busy until a returned promise settles,
        // which its `void` type does not say.
        // eslint-disable-next-line @typescript-eslint/no-misused-promises
        onConfirm={confirm}
        onCancel={focusTrigger}
        onOpenChange={cancel.onOpenChange}
        destroyOnHidden
        cancelButtonProps={cancelProps}
        okButtonProps={{ danger: danger === true, onKeyDown: focusTriggerOnEscape }}
      >
        <Button ref={trigger} danger={danger === true} {...button}>
          {children}
        </Button>
      </Popconfirm>
    </span>
  );
}
