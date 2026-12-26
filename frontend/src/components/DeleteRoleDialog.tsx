import { Modal } from 'antd';

import { useActionFocus } from '../hooks/useActionFocus';
import { useReturnFocus } from '../hooks/useReturnFocus';
import { useDeleteRole } from '../hooks/useRoles';
import type { RoleDetail } from '../lib/api/client';
import { messages } from '../lib/messages';
import { SaveErrors } from './SaveErrors';

const text = messages.roles;

interface DeleteRoleDialogProps {
  role: RoleDetail;
  onClose: () => void;
  onDeleted: () => void;
}

/**
 * Asks before a Role is removed. Batal has the focus, and why the server refused stays in the
 * dialog.
 */
export function DeleteRoleDialog({ role, onClose, onDeleted }: DeleteRoleDialogProps) {
  const remove = useDeleteRole();
  const { sentFrom, mayFocus } = useActionFocus();
  useReturnFocus();
  return (
    <Modal
      open
      title={text.deleteTitle(role.name)}
      okText={text.delete}
      cancelText={text.cancel}
      confirmLoading={remove.isPending}
      onOk={() => {
        sentFrom();
        remove.mutate({ id: role.id, version: role.version }, { onSuccess: onDeleted });
      }}
      onCancel={onClose}
      okButtonProps={{ danger: true }}
      cancelButtonProps={{ autoFocus: true }}
      closable={false}
    >
      <SaveErrors
        error={remove.error}
        fields={[]}
        conflictMessage={text.deleteConflict}
        failedMessage={text.deleteFailed}
        mayFocus={mayFocus}
      />
      {text.deleteHelp}
    </Modal>
  );
}
