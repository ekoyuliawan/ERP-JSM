import { Modal } from 'antd';

import { useActionFocus } from '../hooks/useActionFocus';
import { useReturnFocus } from '../hooks/useReturnFocus';
import { useDeleteRole } from '../hooks/useRoles';
import type { RoleDetail } from '../lib/api/client';
import { VersionConflictError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { ReloadableConflict } from './ReloadableConflict';
import { SaveErrors } from './SaveErrors';

const text = messages.roles;

interface DeleteRoleDialogProps {
  role: RoleDetail;
  onClose: () => void;
  onDeleted: () => void;
  /** Loads the Role again and closes the dialog, after someone else saved it first. */
  onReload: () => void;
  reloading: boolean;
}

/**
 * Asks before a Role is removed. Batal has the focus, and why the server refused stays in the
 * dialog. After a conflict nothing is removed until what the other User saved has been loaded.
 */
export function DeleteRoleDialog({
  role,
  onClose,
  onDeleted,
  onReload,
  reloading,
}: DeleteRoleDialogProps) {
  const remove = useDeleteRole();
  const { sentFrom, mayFocus } = useActionFocus();
  useReturnFocus();
  const conflict = remove.error instanceof VersionConflictError ? remove.error : null;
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
      okButtonProps={{ danger: true, disabled: conflict !== null }}
      cancelButtonProps={{ autoFocus: true }}
      closable={false}
    >
      {conflict !== null ? (
        <ReloadableConflict
          failure={conflict}
          message={text.conflict}
          reloading={reloading}
          onReload={onReload}
        />
      ) : (
        <SaveErrors
          error={remove.error}
          fields={[]}
          conflictMessage={text.conflict}
          failedMessage={text.deleteFailed}
          mayFocus={mayFocus}
        />
      )}
      {text.deleteHelp}
    </Modal>
  );
}
