import { Button } from 'antd';
import { useState } from 'react';

import { useChangePasswordForm } from '../hooks/useChangePasswordForm';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { messages } from '../lib/messages';
import { ChangePasswordForm } from './ChangePasswordForm';
import { DialogButtons } from './Dialog';
import { FormDialog } from './FormDialog';
import { SuccessMessage } from './SuccessMessage';

const text = messages.password;

/**
 * Changes the User's own password from whichever page is open. It says in place that it did, as
 * that page has no part in it.
 */
export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const form = useChangePasswordForm();
  const [changed, setChanged] = useState(false);
  const unsaved = useUnsavedChanges(form.formState.isDirty && !changed);
  // Closed while it saves, the dialog would leave unsaid whether the password changed.
  const saving = form.formState.isSubmitting;
  return (
    <FormDialog title={text.title} unsaved={unsaved} busy={saving} onClose={onClose}>
      {(close) =>
        changed ? (
          <>
            <SuccessMessage message={text.changed} />
            <DialogButtons>
              <Button onClick={close}>{text.done}</Button>
            </DialogButtons>
          </>
        ) : (
          <ChangePasswordForm
            form={form}
            onChanged={() => {
              unsaved.saved();
              setChanged(true);
            }}
            secondaryAction={
              <Button onClick={close} disabled={saving}>
                {text.cancel}
              </Button>
            }
          />
        )
      }
    </FormDialog>
  );
}
