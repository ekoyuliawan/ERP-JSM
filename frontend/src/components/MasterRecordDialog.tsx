import { useBlocker } from '@tanstack/react-router';
import { Button, Form, Input } from 'antd';
import { type ComponentType, type ReactNode, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  type DefaultValues,
  type Path,
  type Resolver,
  type UseFormReturn,
  useForm,
  useWatch,
} from 'react-hook-form';

import {
  type MasterRecordApi,
  type Versioned,
  useSaveMasterRecord,
} from '../hooks/useMasterRecords';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { VersionConflictError } from '../lib/api/errors';
import { focusFirstError } from '../lib/errorFocus';
import { type MasterValues, codeAndStatusControl } from '../lib/masterRecords';
import type { Entity } from '../lib/queryKeys';
import { placeServerErrors } from '../lib/serverErrors';
import { enabledInputs } from '../lib/formKeys';
import { CheckboxField } from './CheckboxField';
import { ConfirmButton } from './ConfirmButton';
import { DialogButtons } from './Dialog';
import { FailureMessage } from './FailureMessage';
import { FormDialog } from './FormDialog';
import { ReloadableConflict } from './ReloadableConflict';
import { messages } from '../lib/messages';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';
import { TextField } from './TextField';

/** What every master record has: whether it is still in use, and for most a code that names it. */
export interface MasterRecord extends Versioned {
  code?: string;
  /** What a row's buttons call it. */
  name: string;
  is_active: boolean;
  /** Who saved it last, where the server says. */
  updated_by?: { name: string };
}

/** The texts the module shows for one master, from its own messages. */
export interface MasterDialogText {
  addTitle: string;
  editTitle: (code: string) => string;
  submit: string;
  cancel: string;
  saveFailed: string;
  conflict: string;
  /** None for a master without a code, such as User. */
  codeLabel?: string;
  codeFixed?: string;
  activeLabel: string;
}

export interface AfterSaveProps<Added> {
  /** What was added, or what a change revealed. */
  revealed: Added;
  /** The button that opened the dialog that saved it, for the focus to go back to. */
  opener: HTMLElement;
  onClose: () => void;
}

export interface MasterFieldsProps<Record, Values extends MasterValues> {
  form: UseFormReturn<Values>;
  /**
   * The record being changed, as now listed: one saved by someone else meanwhile replaces what the
   * dialog opened on only when asked for. None when adding one.
   */
  record: Record | undefined;
}

/** What a master declares about its create and edit dialog; the module does the rest. */
export interface MasterForm<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
  Added extends Record = Record,
> {
  entity: Entity;
  api: MasterRecordApi<Record, Create, Update, Added>;
  text: MasterDialogText;
  /** Makes the inputs' ids unique on the page, e.g. "cost-center". */
  idPrefix: string;
  resolver: (record: Record | undefined) => Resolver<Values>;
  defaults: (record: Record | undefined) => DefaultValues<Values>;
  /**
   * Fields the form has an input for, in the order on screen: a failed save focuses the first
   * of them with an error. Server errors on any other field are shown above the form.
   */
  fields: readonly Path<Values>[];
  toCreate: (values: Values) => Create;
  /** The change without its version, which the module adds; none for a master that cannot change. */
  toUpdate?: (values: Values, record: Record) => Update;
  /** The master's own fields, between the code and the status. */
  Fields: ComponentType<MasterFieldsProps<Record, Values>>;
  /** Whether a change shows the code without letting it change; Bagan Akun lets it change. */
  codeLocked: boolean;
  /**
   * Shown once a record is added, or changed when `revealed` says so, with what the server
   * answered only then, such as a Temporary Password. The dialog then stays while it saves, so
   * that answer is not lost.
   */
  AfterSave?: ComponentType<AfterSaveProps<Added>>;
  /** What the answer to a change holds that AfterSave has to show; none for most changes. */
  revealed?: (changed: Record) => Added | undefined;
  /** What the Aktif box of a record says of itself, and whether it may be changed. */
  activeNote?: (record: Record) => { text: string; locked: boolean } | undefined;
  /** Asked before a save that deactivates the record. */
  confirmDeactivate?: (record: Record) => {
    title: string;
    description: string;
    confirmLabel: string;
  };
  /** An error the master explains in its own way, in place of the save errors. */
  explain?: (error: Error) => ReactNode;
}

interface MasterRecordDialogProps<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
  Added extends Record,
> {
  form: MasterForm<Record, Values, Create, Update, Added>;
  record: Record | undefined;
  onClose: () => void;
  /** Told what AfterSave is to show: what was added, or what a change revealed. */
  onSaved: (added?: Added) => void;
}

/**
 * Adds a master record, or changes one with the version it was opened on: the code is locked
 * on a change unless the master lets it change, and the status can only be changed, not set
 * on a new record.
 */
export function MasterRecordDialog<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
  Added extends Record,
>({
  form: master,
  record: listed,
  onClose,
  onSaved,
}: MasterRecordDialogProps<Record, Values, Create, Update, Added>) {
  const { text, idPrefix, Fields } = master;
  const { create, update } = useSaveMasterRecord(master.entity, master.api);
  // What the input on screen started from, its version included.
  const [record, setRecord] = useState(listed);
  const saving = record === undefined ? create : update;
  const form = useForm<Values>({
    resolver: master.resolver(record),
    mode: 'onTouched',
    shouldFocusError: false,
    defaultValues: master.defaults(record),
  });
  const { control, handleSubmit, setError, setFocus } = form;
  const shared = codeAndStatusControl(control);
  const busy = master.AfterSave !== undefined && saving.isPending;
  const active = useWatch({ control: shared, name: 'is_active' });
  const deactivation =
    record?.is_active === true && !active ? master.confirmDeactivate?.(record) : undefined;
  const note = record === undefined ? undefined : master.activeNote?.(record);
  const unsaved = useUnsavedChanges(form.formState.isDirty && !busy);
  // Nor is the page left under it then, by Back or by closing the tab: there is nothing to discard
  // while the server may already have saved.
  useBlocker({ shouldBlockFn: () => busy, enableBeforeUnload: busy });
  const title = record === undefined ? text.addTitle : text.editTitle(record.code ?? record.name);

  const save = async (values: Values) => {
    try {
      if (record === undefined) {
        onSaved(await create.mutateAsync(master.toCreate(values)));
      } else if (master.toUpdate !== undefined) {
        const changed = await update.mutateAsync({
          record,
          body: master.toUpdate(values, record),
        });
        onSaved(master.revealed?.(changed));
      }
    } catch (error) {
      placeServerErrors(error, master.fields, setError);
    }
  };
  const onSubmit = handleSubmit(save, (errors) => {
    focusFirstError(errors, master.fields, setFocus);
  });

  const explained = saving.error === null ? null : (master.explain?.(saving.error) ?? null);
  const conflict = saving.error instanceof VersionConflictError ? saving.error : null;
  // The list, reloaded after the refusal, may hold what the other one saved.
  const newer =
    record !== undefined && listed !== undefined && listed.version > record.version
      ? listed
      : undefined;
  const body = useRef<HTMLDivElement>(null);
  const openLatest = (latest: Record) => {
    flushSync(() => {
      setRecord(latest);
      form.reset(master.defaults(latest));
      update.reset();
    });
    // After the question, if one was asked, has given the focus back.
    setTimeout(() => {
      body.current?.querySelector<HTMLElement>(enabledInputs)?.focus();
    });
  };
  const codeId = `${idPrefix}-code`;
  return (
    <FormDialog title={title} unsaved={unsaved} busy={busy} onClose={onClose}>
      {(close) => (
        <div ref={body}>
          {conflict !== null && newer !== undefined ? (
            <ReloadableConflict
              failure={conflict}
              message={messages.changedBy(text.conflict, newer.updated_by?.name)}
              reloading={false}
              onReload={() => {
                openLatest(newer);
              }}
              losesInput={form.formState.isDirty}
            />
          ) : explained === null ? (
            <SaveErrors
              error={saving.error}
              fields={master.fields}
              conflictMessage={`${text.conflict} ${messages.reopenForLatest}`}
              failedMessage={text.saveFailed}
            />
          ) : (
            <FailureMessage failure={saving.error}>{explained}</FailureMessage>
          )}
          <Form
            layout="vertical"
            requiredMark={requiredMark}
            aria-label={title}
            // Enter in a field does not go around the question.
            onFinish={() => {
              if (deactivation === undefined) {
                void onSubmit();
              }
            }}
            noValidate
          >
            {text.codeLabel === undefined ? null : record !== undefined && master.codeLocked ? (
              <Form.Item label={text.codeLabel} htmlFor={codeId} extra={text.codeFixed}>
                <Input id={codeId} value={record.code} disabled />
              </Form.Item>
            ) : (
              <TextField
                control={shared}
                idPrefix={idPrefix}
                name="code"
                label={text.codeLabel}
                required
                extra={master.codeLocked ? messages.masterRecords.codeLater : undefined}
              />
            )}
            <Fields key={record?.version} form={form} record={record} />
            {record !== undefined && (
              // Only the server refuses a status, e.g. an Akun Header with active children.
              <CheckboxField
                control={shared}
                idPrefix={idPrefix}
                name="is_active"
                label={text.activeLabel}
                note={note?.text}
                disabled={note?.locked}
              />
            )}
            <DialogButtons>
              <Button onClick={close} disabled={busy}>
                {text.cancel}
              </Button>
              {deactivation === undefined ? (
                <Button type="primary" htmlType="submit" loading={saving.isPending}>
                  {text.submit}
                </Button>
              ) : (
                <ConfirmButton
                  type="primary"
                  {...deactivation}
                  cancelLabel={text.cancel}
                  onConfirm={() => onSubmit()}
                >
                  {text.submit}
                </ConfirmButton>
              )}
            </DialogButtons>
          </Form>
        </div>
      )}
    </FormDialog>
  );
}
