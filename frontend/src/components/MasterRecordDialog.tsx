import { useBlocker } from '@tanstack/react-router';
import { Button, Checkbox, Flex, Form, Input, theme } from 'antd';
import { type ComponentType, type ReactNode, useCallback } from 'react';
import {
  Controller,
  type DefaultValues,
  type Path,
  type Resolver,
  type UseFormReturn,
  useForm,
} from 'react-hook-form';

import {
  type MasterRecordApi,
  type Versioned,
  useSaveMasterRecord,
} from '../hooks/useMasterRecords';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { focusFirstError } from '../lib/errorFocus';
import { type MasterValues, codeAndStatusControl } from '../lib/masterRecords';
import type { Entity } from '../lib/queryKeys';
import { placeServerErrors } from '../lib/serverErrors';
import { FailureMessage } from './FailureMessage';
import { FormDialog } from './FormDialog';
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

export interface AfterCreateProps<Added> {
  added: Added;
  /** The button that added it, for the focus to go back to. */
  opener: HTMLElement;
  onClose: () => void;
}

export interface MasterFieldsProps<Record, Values extends MasterValues> {
  form: UseFormReturn<Values>;
  /** The record being changed; none when adding one. */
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
   * Shown once a record is added, with what the server answered only then, such as a Temporary
   * Password. The dialog then stays while it saves, so that answer is not lost.
   */
  AfterCreate?: ComponentType<AfterCreateProps<Added>>;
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
  /** Told what was added, for a new record. */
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
  record,
  onClose,
  onSaved,
}: MasterRecordDialogProps<Record, Values, Create, Update, Added>) {
  const { token } = theme.useToken();
  const { text, idPrefix, Fields } = master;
  const { create, update } = useSaveMasterRecord(master.entity, master.api);
  const saving = record === undefined ? create : update;
  const form = useForm<Values>({
    resolver: master.resolver(record),
    mode: 'onTouched',
    shouldFocusError: false,
    defaultValues: master.defaults(record),
  });
  const { control, handleSubmit, setError, setFocus } = form;
  const shared = codeAndStatusControl(control);
  // A locked code cannot be typed in, so a change starts at the field after it.
  const firstField =
    record !== undefined && master.codeLocked
      ? master.fields.find((field) => field !== 'code')
      : master.fields[0];
  const focusFirstField = useCallback(
    (element: HTMLElement | null) => {
      if (element !== null && firstField !== undefined) {
        // The dialog is not yet in the document while React commits it.
        setTimeout(() => {
          setFocus(firstField);
        });
      }
    },
    [firstField, setFocus],
  );
  const busy = master.AfterCreate !== undefined && create.isPending;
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
        await update.mutateAsync({ record, body: master.toUpdate(values, record) });
        onSaved();
      }
    } catch (error) {
      placeServerErrors(error, master.fields, setError);
    }
  };
  const onSubmit = handleSubmit(save, (errors) => {
    focusFirstError(errors, master.fields, setFocus);
  });

  const explained = saving.error === null ? null : (master.explain?.(saving.error) ?? null);
  const codeId = `${idPrefix}-code`;
  return (
    <FormDialog title={title} unsaved={unsaved} busy={busy} onClose={onClose}>
      {(close) => (
        <>
          {explained === null ? (
            <SaveErrors
              error={saving.error}
              fields={master.fields}
              conflictMessage={text.conflict}
              failedMessage={text.saveFailed}
            />
          ) : (
            <FailureMessage failure={saving.error}>{explained}</FailureMessage>
          )}
          <div ref={focusFirstField}>
            <Form
              layout="vertical"
              requiredMark={requiredMark}
              aria-label={title}
              onFinish={() => void onSubmit()}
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
              <Fields form={form} record={record} />
              {record !== undefined && (
                <Controller
                  name="is_active"
                  control={shared}
                  render={({ field, fieldState }) => {
                    // Only the server refuses a status, e.g. an Akun Header with active children.
                    const help = fieldState.error?.message;
                    const helpId = `${idPrefix}-is_active-help`;
                    return (
                      <Form.Item
                        validateStatus={help === undefined ? '' : 'error'}
                        help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
                      >
                        <Checkbox
                          ref={field.ref}
                          checked={field.value}
                          onChange={(event) => {
                            field.onChange(event.target.checked);
                          }}
                          aria-invalid={help !== undefined}
                          aria-describedby={help === undefined ? undefined : helpId}
                        >
                          {text.activeLabel}
                        </Checkbox>
                      </Form.Item>
                    );
                  }}
                />
              )}
              <Flex justify="end" gap={token.marginSM}>
                <Button onClick={close} disabled={busy}>
                  {text.cancel}
                </Button>
                <Button type="primary" htmlType="submit" loading={saving.isPending}>
                  {text.submit}
                </Button>
              </Flex>
            </Form>
          </div>
        </>
      )}
    </FormDialog>
  );
}
