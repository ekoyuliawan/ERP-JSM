import { Alert, Button, theme } from 'antd';

import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { messages } from '../lib/messages';
import { ConfirmButton } from './ConfirmButton';
import { FailureMessage } from './FailureMessage';
import styles from './ReloadableConflict.module.css';

interface ReloadableConflictProps {
  /** The refused save; the focus moves here once per new one. */
  failure: Error;
  message: string;
  reloading: boolean;
  /** Settles once the latest version is in, where it has to be loaded. */
  onReload: () => unknown;
  /** What was typed and is not saved would be lost: said, and asked about first. */
  losesInput?: boolean;
}

/**
 * A save refused because someone else changed the record, with Buka versi terbaru to take theirs.
 * What was typed stays until the User asks for it.
 */
export function ReloadableConflict({
  failure,
  message,
  reloading,
  onReload,
  losesInput = false,
}: ReloadableConflictProps) {
  const { token } = theme.useToken();
  // Buka versi terbaru takes the message, and its button, off the page.
  const keepFocus = useKeepFocusInPage();
  return (
    <div ref={keepFocus}>
      <FailureMessage failure={failure}>
        <Alert
          className={styles.conflict ?? ''}
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={message}
          description={losesInput ? messages.losesInput : undefined}
          action={
            losesInput ? (
              <ConfirmButton
                title={messages.openLatestQuestion}
                description={messages.losesInput}
                confirmLabel={messages.openLatest}
                cancelLabel={messages.unsavedChanges.stay}
                onConfirm={async () => {
                  await onReload();
                }}
              >
                {messages.openLatest}
              </ConfirmButton>
            ) : (
              <Button loading={reloading} onClick={onReload}>
                {messages.openLatest}
              </Button>
            )
          }
        />
      </FailureMessage>
    </div>
  );
}
