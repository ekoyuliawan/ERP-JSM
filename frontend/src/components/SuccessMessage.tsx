import { Alert, theme } from 'antd';
import type { ReactNode } from 'react';

import { useFocusWhenShown } from '../hooks/useFocusWhenShown';

/**
 * Says that an action went through. It takes the focus, which the action's button may have left
 * behind, without becoming a stop for the Tab key.
 */
export function SuccessMessage({ message, action }: { message: string; action?: ReactNode }) {
  const { token } = theme.useToken();
  const ref = useFocusWhenShown<HTMLDivElement>(message);
  return (
    <div
      ref={ref}
      role="status"
      tabIndex={-1}
      data-message
      style={{ marginBottom: token.marginMD }}
    >
      <Alert type="success" showIcon role="none" title={message} action={action} />
    </div>
  );
}

/**
 * Says that a dialog's save went through, to screen readers too, while the focus stays on what
 * opened the dialog. Its region is on the page from the start: one that arrives with its words
 * is not read out.
 */
export function SuccessAnnouncement({ message }: { message: string | undefined }) {
  const { token } = theme.useToken();
  return (
    <div role="status">
      {message !== undefined && (
        <Alert
          type="success"
          showIcon
          role="none"
          style={{ marginBottom: token.marginMD }}
          title={message}
        />
      )}
    </div>
  );
}
