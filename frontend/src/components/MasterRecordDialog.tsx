import { Button, Checkbox, Flex, Form, Input, Modal, theme } from 'antd';
import type { ComponentType, ReactNode } from 'react';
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
import { type MasterValues, codeAndStatusControl } from '../lib/masterRecords';
import type { Entity } from '../lib/queryKeys';
import { placeServerErrors } from '../lib/serverErrors';
import { SaveErrors } from './SaveErrors';
import { TextField } from './TextField';

/** What every master record has: a code that names it and whether it is still in use. */
export interface MasterRecord extends Versioned {
  code: string;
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
  codeLabel: string;
  codeFixed?: string;
  activeLabel: string;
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
> {
  entity: Entity;
  api: MasterRecordApi<Record, Create, Update>;
  text: MasterDialogText;
  /** Makes the inputs' ids unique on the page, e.g. "cost-center". */
  idPrefix: string;
  resolver: (record: Record | undefined) => Resolver<Values>;
  defaults: (record: Record | undefined) => DefaultValues<Values>;
  /** Fields the form has an input for; server errors on any other field are shown above it. */
  fields: readonly Path<Values>[];
  toCreate: (values: Values) => Create;
  /** The change without its version, which the module adds. */
  toUpdate: (values: Values, record: Record) => Update;
  /** The master's own fields, between the code and the status. */
  Fields: ComponentType<MasterFieldsProps<Record, Values>>;
  /** Whether a change shows the code without letting it change; Bagan Akun lets it change. */
  codeLocked: boolean;
  /** An error the master explains in its own way, in place of the save errors. */
  explain?: (error: Error) => ReactNode;
}

interface MasterRecordDialogProps<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
> {
  form: MasterForm<Record, Values, Create, Update>;
  record: Record | undefined;
  onClose: () => void;
  onSaved: () => void;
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
>({
  form: master,
  record,
  onClose,
  onSaved,
}: MasterRecordDialogProps<Record, Values, Create, Update>) {
  const { token } = theme.useToken();
  const { text, idPrefix, Fields } = master;
  const { create, update } = useSaveMasterRecord(master.entity, master.api);
  const saving = record === undefined ? create : update;
  const form = useForm<Values>({
    resolver: master.resolver(record),
    mode: 'onTouched',
    defaultValues: master.defaults(record),
  });
  const { control, handleSubmit, setError } = form;
  const shared = codeAndStatusControl(control);
  const title = record === undefined ? text.addTitle : text.editTitle(record.code);

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (record === undefined) {
        await create.mutateAsync(master.toCreate(values));
      } else {
        await update.mutateAsync({ record, body: master.toUpdate(values, record) });
      }
      onSaved();
    } catch (error) {
      placeServerErrors(error, master.fields, setError);
    }
  });

  const explained = saving.error === null ? null : (master.explain?.(saving.error) ?? null);
  const codeId = `${idPrefix}-code`;
  return (
    <Modal open title={title} onCancel={onClose} footer={null} destroyOnHidden>
      {explained ?? (
        <SaveErrors
          error={saving.error}
          fields={master.fields}
          conflictMessage={text.conflict}
          failedMessage={text.saveFailed}
        />
      )}
      <Form layout="vertical" aria-label={title} onFinish={() => void onSubmit()} noValidate>
        {record !== undefined && master.codeLocked ? (
          <Form.Item label={text.codeLabel} htmlFor={codeId} extra={text.codeFixed}>
            <Input id={codeId} value={record.code} disabled />
          </Form.Item>
        ) : (
          <TextField control={shared} idPrefix={idPrefix} name="code" label={text.codeLabel} />
        )}
        <Fields form={form} record={record} />
        {record !== undefined && (
          <Controller
            name="is_active"
            control={shared}
            render={({ field }) => (
              <Form.Item>
                <Checkbox
                  checked={field.value}
                  onChange={(event) => {
                    field.onChange(event.target.checked);
                  }}
                >
                  {text.activeLabel}
                </Checkbox>
              </Form.Item>
            )}
          />
        )}
        <Flex justify="end" gap={token.marginSM}>
          <Button onClick={onClose}>{text.cancel}</Button>
          <Button type="primary" htmlType="submit" loading={saving.isPending}>
            {text.submit}
          </Button>
        </Flex>
      </Form>
    </Modal>
  );
}
