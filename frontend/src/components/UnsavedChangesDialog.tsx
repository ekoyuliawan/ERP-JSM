import { Modal } from 'antd';

import type { UnsavedChanges } from '../hooks/useUnsavedChanges';
import { messages } from '../lib/messages';

const text = messages.unsavedChanges;

/** The one question asked before changed input is lost. Staying is the safe answer: it has the
 * focus, and Escape means it. */
export function UnsavedChangesDialog({ changes }: { changes: UnsavedChanges }) {
  return (
    <Modal
      open={changes.asking}
      title={text.title}
      okText={text.discard}
      cancelText={text.stay}
      onOk={changes.discard}
      onCancel={changes.stay}
      okButtonProps={{ danger: true }}
      cancelButtonProps={{ autoFocus: true }}
      closable={false}
      destroyOnHidden
    >
      {text.body}
    </Modal>
  );
}
