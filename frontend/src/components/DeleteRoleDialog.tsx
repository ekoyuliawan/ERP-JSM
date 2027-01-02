import type { ButtonProps } from 'antd';
import type { RefAttributes } from 'react';

import { useActionFocus } from '../hooks/useActionFocus';
import { useReturnFocus } from '../hooks/useReturnFocus';
import { useDeleteRole } from '../hooks/useRoles';
import type { RoleDetail } from '../lib/api/client';
import { VersionConflictError } from '../lib/api/errors';
import { useFocusOnMount } from '../hooks/useFocusOnMount';
import { messages } from '../lib/messages';
import { Dialog } from './Dialog';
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
  /** The form behind holds something not saved, which loading the Role again loses. */
  losesInput: boolean;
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
  losesInput,
}: DeleteRoleDialogProps) {
  const remove = useDeleteRole();
  const { sentFrom, mayFocus } = useActionFocus();
  useReturnFocus();
  // Not `autoFocus`, which does nothing in a popup: without it the close button would have the focus.
  const cancelProps: ButtonProps & RefAttributes<HTMLButtonElement> = { ref: useFocusOnMount() };
  const conflict = remove.error instanceof VersionConflictError ? remove.error : null;
  return (
    <Dialog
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
      cancelButtonProps={cancelProps}
    >
      {conflict !== null ? (
        <ReloadableConflict
          failure={conflict}
          message={text.conflict}
          reloading={reloading}
          onReload={onReload}
          losesInput={losesInput}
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
    </Dialog>
  );
}
