import { Alert, Button, theme } from 'antd';
import { useState } from 'react';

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
  // Once something could be lost it stays so while the message is up: loading theirs empties the
  // form before the message leaves, and the button that asked must still be there then.
  const [asks, setAsks] = useState(losesInput);
  if (losesInput && !asks) {
    setAsks(true);
  }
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
          description={asks ? messages.losesInput : undefined}
          action={
            asks ? (
              <ConfirmButton
                title={messages.openLatestQuestion}
                description={messages.losesInput}
                confirmLabel={messages.openLatest}
                cancelLabel={messages.unsavedChanges.stay}
                discards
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
