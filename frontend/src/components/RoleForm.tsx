import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from '@tanstack/react-router';
import { Alert, Button, Card, Form, Typography, theme } from 'antd';
import { type ReactNode, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { useSaveRole } from '../hooks/useRoles';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { RoleDetail } from '../lib/api/client';
import { VersionConflictError } from '../lib/api/errors';
import { formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { type RoleValues, roleDefaults, roleFields, roleSchema } from '../lib/roleForm';
import { placeServerErrors } from '../lib/serverErrors';
import styles from './DocumentFormPage.module.css';
import { FormBar } from './FormBar';
import { FormColumn } from './FormColumn';
import { PermissionTable } from './PermissionTable';
import { ReloadableConflict } from './ReloadableConflict';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';
import { TextField } from './TextField';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';

const text = messages.roles;
const permissionsErrorId = 'role-permissions-error';

interface RoleFormProps {
  /** The Role to change; a new one when left out. */
  role?: RoleDetail | undefined;
  /** Loads the Role again and starts the form over, after someone else saved it first. */
  onReload?: (() => void) | undefined;
  reloading?: boolean;
  /** What else acts on the Role, given it as the form shows it, so both act on one version. */
  children?: ((shown: RoleDetail) => ReactNode) | undefined;
}

/** The name and Permissions of a Role, with its way of saving in sight at the foot of the window. */
export function RoleForm({ role, onReload, reloading = false, children }: RoleFormProps) {
  const save = useSaveRole();
  const { token } = theme.useToken();
  const navigate = useNavigate();
  // What the input on screen started from, its version included. Newer data takes its place only
  // while nothing is unsaved: a save then sends the version the edit started from, so what someone
  // else saved meanwhile is reported as a conflict instead of being overwritten.
  const [start, setStart] = useState(role);
  const { control, handleSubmit, setError, formState } = useForm<RoleValues>({
    resolver: zodResolver(roleSchema),
    mode: 'onTouched',
    values: roleDefaults(start),
  });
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

  return (
    <>
      <UnsavedChangesDialog changes={unsaved} />
      {save.error instanceof VersionConflictError ? (
        <ReloadableConflict
          failure={save.error}
          message={text.conflict}
          reloading={reloading}
          onReload={() => onReload?.()}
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
        onFinish={() => void onSubmit()}
        noValidate
        className={styles.form ?? ''}
      >
        <Card>
          <FormColumn>
            <TextField
              control={control}
              idPrefix="role"
              name="name"
              label={text.nameFieldLabel}
              required
            />
          </FormColumn>
          {start !== undefined && (
            <Typography.Text type="secondary">{lastChange(start)}</Typography.Text>
          )}
        </Card>
        <Controller
          control={control}
          name="permissions"
          render={({ field, fieldState }) => (
            <Card
              title={
                <h2 style={{ fontSize: token.fontSizeHeading5, margin: 0 }}>
                  {text.permissionsTitle}
                </h2>
              }
            >
              {/* Where a refused save puts the focus. */}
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
                <PermissionTable value={field.value} onChange={field.onChange} />
              </div>
            </Card>
          )}
        />
        <FormBar
          errorCount={Object.keys(formState.errors).length}
          submitCount={formState.submitCount}
          hints={null}
          total={
            <Controller
              control={control}
              name="permissions"
              render={({ field }) => <span>{text.selectedCount(field.value.length)}</span>}
            />
          }
        >
          <Link to="/settings/roles">{text.cancel}</Link>
          <Button type="primary" htmlType="submit" loading={save.isPending}>
            {text.save}
          </Button>
        </FormBar>
      </Form>
      {start !== undefined && children?.(start)}
    </>
  );
}

function lastChange(role: RoleDetail): string {
  const at = formatDateTime(role.updated_at);
  return role.updated_by === undefined
    ? text.lastChangeBySystem(at)
    : text.lastChange(at, role.updated_by.name);
}
