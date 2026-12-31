import { Button, type ButtonProps, Popconfirm } from 'antd';
import { type KeyboardEvent, type ReactNode, type RefAttributes, useRef, useState } from 'react';

import { useFocusOnOpen } from '../hooks/useFocusOnOpen';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { questionIcon } from './noticeIcons';

interface ConfirmButtonProps extends Pick<
  ButtonProps,
  'aria-label' | 'children' | 'className' | 'danger' | 'disabled' | 'size' | 'tabIndex' | 'type'
> {
  /** The question, and what saying yes to it does. */
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  /**
   * Sends the action, told the button that asked. Both buttons of the question stay busy until
   * this settles.
   */
  onConfirm: (button: HTMLButtonElement | null) => Promise<unknown>;
}

/**
 * A button that asks before it acts. Batal takes the focus on every opening, so the keyboard
 * reaches the question and a second Enter does not act. However the question closes, the focus
 * goes back to the button, unless the User has moved elsewhere, or to the page's content once
 * the button leaves it; a page that says how the action went moves the focus on to that
 * message, which keeps it. A rejected action is the page's to show. A primary button stands as an
 * ordinary one while its question is open, so that the answer is the one yellow button.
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
  // Kept on the button as well: a question dismissed mid-request must not be asked again.
  const [sending, setSending] = useState(false);
  const [asking, setAsking] = useState(false);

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
    const pressed = document.activeElement;
    setSending(true);
    try {
      await onConfirm(trigger.current);
    } catch {
      // The page shows why.
    }
    setSending(false);
    // Anywhere in the question counts, such as on Batal: it closes under the focus.
    const question = pressed?.closest('[role="tooltip"]') ?? pressed;
    if (
      document.activeElement === document.body ||
      question?.contains(document.activeElement) === true
    ) {
      focusTrigger();
    }
  };

  return (
    // Popconfirm takes the button's ref over, so what keeps the focus in the page sits around it.
    <span ref={keepFocus} style={{ display: 'contents' }}>
      <Popconfirm
        title={title}
        description={description}
        icon={questionIcon}
        okText={confirmLabel}
        cancelText={cancelLabel}
        disabled={button.disabled === true}
        // AntD keeps the popup open and its button busy until a returned promise settles,
        // which its `void` type does not say.
        // eslint-disable-next-line @typescript-eslint/no-misused-promises
        onConfirm={confirm}
        onCancel={focusTrigger}
        onOpenChange={(open) => {
          cancel.onOpenChange(open);
          setAsking(open);
        }}
        destroyOnHidden
        cancelButtonProps={cancelProps}
        okButtonProps={{ danger: danger === true, onKeyDown: focusTriggerOnEscape }}
      >
        <Button
          ref={trigger}
          danger={danger === true}
          loading={sending}
          {...button}
          {...(asking && button.type === 'primary' && { type: 'default' })}
        >
          {children}
        </Button>
      </Popconfirm>
    </span>
  );
}
