import { Button, type ButtonProps } from 'antd';
import { type ReactNode, type RefAttributes, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { useFocusOnOpen } from '../hooks/useFocusOnOpen';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { Dialog } from './Dialog';

interface ConfirmButtonProps extends Pick<
  ButtonProps,
  'aria-label' | 'children' | 'className' | 'danger' | 'disabled' | 'size' | 'tabIndex' | 'type'
> {
  /** The question, and what saying yes to it does. */
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  /** Saying yes throws away what was typed: the answer is red, the button that asks is not. */
  discards?: boolean;
  /**
   * Sends the action, told the button that asked. The answer stays busy until this settles.
   */
  onConfirm: (button: HTMLButtonElement | null) => Promise<unknown>;
}

/**
 * A button that asks before it acts, in a dialog named by the question: a popup beside the button
 * is a nameless tooltip to a screen reader (#710). Batal takes the focus on every opening, so the
 * keyboard reaches the question and a second Enter does not act. However the question closes, the
 * focus goes back to the button, unless the User has moved elsewhere, or to the page's content
 * once the button leaves it; a page that says how the action went moves the focus on to that
 * message, which keeps it. A rejected action is the page's to show. A primary button stands as an
 * ordinary one while its question is open, so that the answer is the one yellow button.
 */
export function ConfirmButton({
  title,
  description,
  confirmLabel,
  cancelLabel,
  discards = false,
  onConfirm,
  danger,
  children,
  ...button
}: ConfirmButtonProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const keepFocus = useKeepFocusInPage();
  // Not `autoFocus`, which does nothing in a popup.
  const onOpen = useFocusOnOpen();
  const cancelProps: ButtonProps & RefAttributes<HTMLButtonElement> = { ref: onOpen.ref };
  // Kept on the button as well: a question dismissed mid-request must not be asked again.
  const [sending, setSending] = useState(false);
  const [asking, setAsking] = useState(false);

  const focusTrigger = () => {
    trigger.current?.focus();
  };
  // The dialog is taken away as it closes, so that the focus it holds is free to move at once.
  const close = () => {
    flushSync(() => {
      setAsking(false);
    });
  };
  const cancel = () => {
    close();
    focusTrigger();
  };
  const confirm = async () => {
    // Held on to: what was confirmed may take the button off the page before this goes on.
    const asker = trigger.current;
    const page = asker?.closest('main');
    setSending(true);
    try {
      await onConfirm(asker);
    } catch {
      // The page shows why.
    }
    setSending(false);
    close();
    // Anywhere the User has gone keeps the focus; one it held in the question falls to the body.
    if (document.activeElement === document.body) {
      if (asker?.isConnected === false) {
        page?.focus({ preventScroll: true });
      } else {
        focusTrigger();
      }
    }
  };

  return (
    <span ref={keepFocus} style={{ display: 'contents' }}>
      <Button
        ref={trigger}
        danger={danger === true}
        loading={sending}
        onClick={() => {
          // Safari leaves the focus where it was on a click, and AntD gives it back to there.
          focusTrigger();
          onOpen.onOpenChange(true);
          setAsking(true);
        }}
        {...button}
        {...(asking && button.type === 'primary' && { type: 'default' })}
      >
        {children}
      </Button>
      {asking && (
        <Dialog
          open
          title={title}
          // Batal and Escape close it; the icon of AntD's close button is read out in English.
          closable={false}
          okText={confirmLabel}
          cancelText={cancelLabel}
          onOk={() => void confirm()}
          onCancel={cancel}
          // Not `confirmLoading`, which would also hold the question open while it is sent.
          okButtonProps={{ danger: discards || danger === true, loading: sending }}
          cancelButtonProps={cancelProps}
        >
          {description}
        </Dialog>
      )}
    </span>
  );
}
