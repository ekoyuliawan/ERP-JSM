import { Modal } from 'antd';
import { type ReactNode, useCallback } from 'react';

import { useReturnFocus } from '../hooks/useReturnFocus';
import type { UnsavedChanges } from '../hooks/useUnsavedChanges';
import { messages } from '../lib/messages';
import { wideDialogWidth } from '../theme';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';

const enabledInputs = 'input:not([type="hidden"]):enabled, textarea:enabled, select:enabled';

interface FormDialogProps {
  title: string;
  /** From useUnsavedChanges, told whether the input has changed. */
  unsaved: UnsavedChanges;
  /**
   * Set while a save runs that only the dialog tells the outcome of: it then stays, however it
   * is asked to close.
   */
  busy?: boolean;
  /** For a dialog that shows more than its inputs, such as a table. */
  wide?: boolean;
  onClose: () => void;
  /** `close` is what Batal does: like Escape and the close button, it asks before input is lost. */
  children: (close: () => void) => ReactNode;
}

/**
 * A dialog holding input, taken away by whoever opened it: however it is closed, and on leaving
 * the page under it, changed input is asked about first. It opens with the focus on the first
 * input that can be typed in.
 */
export function FormDialog({
  title,
  unsaved,
  busy = false,
  wide = false,
  onClose,
  children,
}: FormDialogProps) {
  useReturnFocus();
  const focusFirstInput = useCallback((body: HTMLDivElement | null) => {
    if (body === null) {
      return;
    }
    // The dialog is not yet in the document while React commits it.
    const due = setTimeout(() => {
      if (!body.contains(document.activeElement)) {
        body.querySelector<HTMLElement>(enabledInputs)?.focus();
      }
    });
    return () => {
      clearTimeout(due);
    };
  }, []);
  const close = () => {
    if (!busy) {
      unsaved.guard(onClose);
    }
  };
  return (
    <>
      {/* Beside the dialog, not inside it: its Escape would reach the dialog's too. */}
      <UnsavedChangesDialog changes={unsaved} title={messages.unsavedChanges.discardTitle(title)} />
      <Modal
        open
        title={title}
        onCancel={close}
        footer={null}
        destroyOnHidden
        {...(wide && { width: wideDialogWidth })}
      >
        <div ref={focusFirstInput}>{children(close)}</div>
      </Modal>
    </>
  );
}
