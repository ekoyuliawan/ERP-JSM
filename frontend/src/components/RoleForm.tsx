import { zodResolver } from '@hookform/resolvers/zod';
import { PencilSimpleIcon } from '@phosphor-icons/react/dist/csr/PencilSimple';
import { Link, useNavigate } from '@tanstack/react-router';
import { Alert, Button, Card, Flex, Form, theme, Typography } from 'antd';
import { type ReactNode, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { usePageHelp } from '../hooks/useScreenShortcuts';
import { useFocusFirstEmpty } from '../hooks/useFocusFirstEmpty';
import { useOneSave } from '../hooks/useOneSave';

import { useSaveKeys } from '../hooks/useSaveKeys';
import { useSaveRole } from '../hooks/useRoles';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { Permission, RoleDetail } from '../lib/api/client';
import { VersionConflictError } from '../lib/api/errors';
import { formatDateTime } from '../lib/dates';
import { Controller } from '../lib/formController';
import { messages } from '../lib/messages';
import {
  type RoleValues,
  changedPermissions,
  roleDefaults,
  roleFields,
  roleSchema,
} from '../lib/roleForm';
import { placeServerErrors } from '../lib/serverErrors';
import styles from './DocumentFormPage.module.css';
import { FormBar } from './FormBar';
import { PermissionModules } from './PermissionTable';
import { ReloadableConflict } from './ReloadableConflict';
import own from './RoleForm.module.css';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';
import { TextField } from './TextField';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';

const text = messages.roles;
const permissionsErrorId = 'role-permissions-error';

interface RoleFormProps {
  /** The Role to change; a new one when left out. */
  role?: RoleDetail | undefined;
  /** The Permissions a new Role starts with, copied from another. */
  copied?: readonly Permission[] | undefined;
  /** Loads the Role again and starts the form over, after someone else saved it first. */
  onReload?: (() => Promise<void>) | undefined;
  reloading?: boolean;
  /** What else acts on the Role, given it as the form shows it, so both act on one version. */
  children?: ((shown: RoleDetail, typed: boolean) => ReactNode) | undefined;
}

/** The name and Permissions of a Role, with its way of saving in sight at the foot of the window. */
export function RoleForm({ role, copied, onReload, reloading = false, children }: RoleFormProps) {
  const { token } = theme.useToken();
  usePageHelp(messages.help.role);
  const save = useSaveRole();
  const navigate = useNavigate();
  // What the input on screen started from, its version included. Newer data takes its place only
  // while nothing is unsaved: a save then sends the version the edit started from, so what someone
  // else saved meanwhile is reported as a conflict instead of being overwritten.
  const [start, setStart] = useState(role);
  const form = useForm<RoleValues>({
    resolver: zodResolver(roleSchema),
    mode: 'onTouched',
    values: roleDefaults(start, copied),
  });
  const { control, handleSubmit, setError, formState } = form;
  const held = useWatch({ control, name: 'permissions' });
  const changed = start === undefined ? 0 : changedPermissions(start.permissions, held);
  useFocusFirstEmpty(form, ['name']);
  if (!formState.isDirty && role !== undefined && start?.version !== role.version) {
    setStart(role);
  }
  const unsaved = useUnsavedChanges(formState.isDirty);

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await save.mutateAsync(
        start === undefined
          ? { body: values }
          : { id: start.id, body: { ...values, version: start.version } },
      );
      if (!unsaved.saved()) {
        void navigate({
          to: '/settings/roles',
          ignoreBlocker: true,
          state: { notice: text.saved(saved.name) },
        });
      }
    } catch (error) {
      // Other failures are shown above the form.
      placeServerErrors(error, roleFields, setError);
    }
  });

  const submit = useOneSave(onSubmit);
  useSaveKeys({ save: submit });
  let summary = text.selectedCount(held.length);
  if (start !== undefined) {
    if (changed > 0) {
      summary = text.changedCount(changed);
    } else {
      summary = formState.isDirty ? messages.masterPage.changed : messages.masterPage.unchanged;
    }
  }

  return (
    <>
      <span data-no-buttons-on-paper hidden />
      <UnsavedChangesDialog
        changes={unsaved}
        title={messages.unsavedChanges.discardTitle(
          role === undefined ? text.newTitle : text.editTitle(role.name),
        )}
      />
      {save.error instanceof VersionConflictError ? (
        <ReloadableConflict
          failure={save.error}
          message={messages.changedBy(
            text.conflict,
            start !== undefined && role !== undefined && role.version > start.version
              ? role.updated_by?.name
              : undefined,
          )}
          reloading={reloading}
          onReload={() => onReload?.()}
          losesInput={formState.isDirty}
        />
      ) : (
        <SaveErrors
          error={save.error}
          fields={roleFields}
          conflictMessage={text.conflict}
          failedMessage={text.saveFailed}
        />
      )}
      <Form
        layout="vertical"
        requiredMark={requiredMark}
        aria-label={start === undefined ? text.newTitle : text.editPageTitle}
        onFinish={submit}
        noValidate
        className={styles.form ?? ''}
      >
        {/* One card, its Nama on one row: the Permissions take the rest of the window (#667). */}
        <Card styles={{ body: { paddingBlock: token.paddingSM } }}>
          <div className={own.head}>
            <div className={own.name}>
              <TextField
                control={control}
                idPrefix="role"
                name="name"
                label={text.nameFieldLabel}
                required
              />
            </div>
            {start !== undefined && (
              <Typography.Text type="secondary">{lastChange(start)}</Typography.Text>
            )}
          </div>
          <Controller
            control={control}
            name="permissions"
            render={({ field, fieldState }) => (
              // Where a refused save puts the focus.
              <div
                ref={field.ref}
                tabIndex={-1}
                role="group"
                aria-label={text.permissionsTitle}
                aria-describedby={fieldState.error === undefined ? undefined : permissionsErrorId}
              >
                {fieldState.error !== undefined && (
                  <Alert
                    id={permissionsErrorId}
                    type="error"
                    showIcon
                    title={fieldState.error.message}
                  />
                )}
                <PermissionModules value={field.value} onChange={field.onChange} />
              </div>
            )}
          />
        </Card>
        <FormBar
          errorCount={Object.keys(formState.errors).length}
          submitCount={formState.submitCount}
          hints={
            <Flex align="center" gap="small">
              <PencilSimpleIcon aria-hidden />
              <Flex vertical>
                <span>{summary}</span>
                {changed > 0 && (
                  <Typography.Text type="secondary">{text.appliesLater}</Typography.Text>
                )}
              </Flex>
            </Flex>
          }
          total={null}
        >
          <Link to="/settings/roles">{text.cancel}</Link>
          <Button
            type={formState.isDirty ? 'primary' : 'default'}
            htmlType="submit"
            loading={save.isPending}
          >
            {text.save}
          </Button>
        </FormBar>
      </Form>
      {start !== undefined && children?.(start, formState.isDirty)}
    </>
  );
}

function lastChange(role: RoleDetail): string {
  const at = formatDateTime(role.updated_at);
  return role.updated_by === undefined
    ? text.lastChangeBySystem(at)
    : text.lastChange(at, role.updated_by.name);
}
