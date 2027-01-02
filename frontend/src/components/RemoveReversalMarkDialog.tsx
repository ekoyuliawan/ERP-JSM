import { Alert, Button, theme } from 'antd';

import { useActionFocus } from '../hooks/useActionFocus';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { useReturnFocus } from '../hooks/useReturnFocus';
import { PermissionDeniedError, VersionConflictError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { Dialog, DialogButtons } from './Dialog';
import { FailureMessage } from './FailureMessage';
import { PostingRecap, type RecapRow } from './PostingRecap';
import { refusalAlert } from './RefusalAlert';

const text = messages.manualJournals;

interface RemoveReversalMarkDialogProps {
  number: string;
  /** What is read back of the journal, as its number alone does not tell which it is. */
  rows: readonly RecapRow[];
  /** Removes the mark; the dialog closes once it resolves and shows why if it rejects. */
  onRemove: () => Promise<unknown>;
  pending: boolean;
  error: Error | null;
  onClose: () => void;
}

/** Asks before the mark Perlu dibalik is removed, which cannot be set again. */
export function RemoveReversalMarkDialog({
  number,
  rows,
  onRemove,
  pending,
  error,
  onClose,
}: RemoveReversalMarkDialogProps) {
  const { token } = theme.useToken();
  useReturnFocus();
  // Batal, the first button, so a second Enter does not act.
  const focusCancel = useDialogFocus('button');
  const { sentFrom, mayFocus } = useActionFocus();
  // Asking again could only be refused again.
  const refused = error instanceof VersionConflictError || error instanceof PermissionDeniedError;
  // A request that runs is told here, so the dialog stays until it is answered.
  const close = () => {
    if (!pending) {
      onClose();
    }
  };
  const confirm = async () => {
    sentFrom();
    try {
      await onRemove();
      onClose();
    } catch {
      // The dialog shows why.
    }
  };
  const style = { marginBottom: token.marginMD };
  return (
    <Dialog
      open
      title={text.removeMarkTitle(number)}
      // Batal and Escape close it; the icon of AntD's close button is read out in English.
      closable={false}
      footer={null}
      onCancel={close}
      destroyOnHidden
    >
      <div ref={focusCancel}>
        <div style={style}>
          <PostingRecap rows={rows} help={text.removeMarkHelp} />
        </div>
        <FailureMessage failure={error ?? undefined} mayFocus={mayFocus}>
          {error !== null &&
            (refusalAlert(error, text.removeMarkConflict, style) ?? (
              <Alert type="error" showIcon style={style} title={text.removeMarkFailed} />
            ))}
        </FailureMessage>
        <DialogButtons>
          <Button onClick={close}>
            {refused ? messages.sourceDocument('').close : messages.sourceDocument('').cancel}
          </Button>
          {/* Red, as every step that cannot be undone. */}
          {!refused && (
            <Button type="primary" danger loading={pending} onClick={() => void confirm()}>
              {text.removeMarkConfirm}
            </Button>
          )}
        </DialogButtons>
      </div>
    </Dialog>
  );
}
