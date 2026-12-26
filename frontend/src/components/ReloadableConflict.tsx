import { Alert, Button, theme } from 'antd';

import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { messages } from '../lib/messages';
import { FailureMessage } from './FailureMessage';

interface ReloadableConflictProps {
  /** The refused save; the focus moves here once per new one. */
  failure: Error;
  message: string;
  reloading: boolean;
  onReload: () => void;
}

/**
 * A save refused because someone else changed the record, with Muat ulang to take theirs. What
 * was typed stays until the User asks for it.
 */
export function ReloadableConflict({
  failure,
  message,
  reloading,
  onReload,
}: ReloadableConflictProps) {
  const { token } = theme.useToken();
  // Muat ulang takes the message, and its button, off the page.
  const keepFocus = useKeepFocusInPage();
  return (
    <div ref={keepFocus}>
      <FailureMessage failure={failure}>
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={message}
          action={
            <Button loading={reloading} onClick={onReload}>
              {messages.reload}
            </Button>
          }
        />
      </FailureMessage>
    </div>
  );
}
