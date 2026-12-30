import { Button, Modal } from 'antd';
import { useState } from 'react';

import type { UnsavedChanges } from '../hooks/useUnsavedChanges';
import { messages } from '../lib/messages';

const text = messages.unsavedChanges;

interface UnsavedChangesDialogProps {
  changes: UnsavedChanges;
  /** What the question is about, such as "Simpan perubahan DRAFT-0011?". */
  title: string;
  /** Given where a Draf can be saved as it stands: saves it, then what was held goes on. */
  onSave?: (() => Promise<void>) | undefined;
}

/**
 * The one question asked before changed input is lost. Staying is the safe answer: it has the
 * focus, and Escape means it.
 */
export function UnsavedChangesDialog({ changes, title, onSave }: UnsavedChangesDialogProps) {
  // Answered with Simpan draf: the question is out of the way while the save runs, so what the
  // save says, and the field it may put the focus on, are the form's to show.
  const [saving, setSaving] = useState(false);
  const save = () => {
    setSaving(true);
    void onSave?.().finally(() => {
      setSaving(false);
    });
  };
  return (
    <Modal
      open={changes.asking && !saving}
      title={title}
      closable={false}
      destroyOnHidden
      okText={onSave === undefined ? text.discard : messages.documentForm.save}
      cancelText={text.stay}
      onOk={onSave === undefined ? changes.discard : save}
      onCancel={changes.stay}
      okButtonProps={{ danger: onSave === undefined }}
      cancelButtonProps={{ autoFocus: true }}
      // What held the focus is behind the save by then.
      focusable={{ focusTriggerAfterClose: !saving }}
      {...(onSave !== undefined && {
        footer: (_, { OkBtn, CancelBtn }) => (
          <>
            <Button onClick={changes.discard}>{text.discard}</Button>
            <CancelBtn />
            <OkBtn />
          </>
        ),
      })}
    >
      {text.body}
    </Modal>
  );
}
