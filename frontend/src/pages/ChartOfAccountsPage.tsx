import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Flex,
  Form,
  Input,
  Modal,
  Radio,
  Select,
  Spin,
  Table,
  Tag,
  theme,
  type TableColumnsType,
} from 'antd';
import { type ReactNode, useState } from 'react';
import { type Control, Controller, type FieldPath, useForm } from 'react-hook-form';

import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { useAccounts, useCreateAccount, useUpdateAccount } from '../hooks/useAccounts';
import { useMe } from '../hooks/useAuth';
import {
  type AccountFormValues,
  accountFormFields,
  accountFormSchema,
  accountTypes,
  accountValues,
  newAccountValues,
  parentOptions,
  toCreateRequest,
  toUpdateRequest,
} from '../lib/accountForm';
import type { Account, AccountTreeNode } from '../lib/api/client';
import {
  PermissionDeniedError,
  ServerValidationError,
  VersionConflictError,
} from '../lib/api/errors';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';

const text = messages.accounts;

export function ChartOfAccountsPage() {
  return (
    <RequirePermission permission="account.read">
      <ChartOfAccountsContent />
    </RequirePermission>
  );
}

/** Which Account the editor is open for: a new one, or an existing one. */
type Editor = { mode: 'create' } | { mode: 'edit'; account: Account };

interface AccountRow {
  key: string;
  account: Account;
  children?: AccountRow[];
}

// A header without children gets no `children` at all, so the table shows no expand icon.
function toRows(nodes: AccountTreeNode[]): AccountRow[] {
  return nodes.map(({ account, children }) =>
    children.length === 0
      ? { key: account.id, account }
      : { key: account.id, account, children: toRows(children) },
  );
}

function parentKeys(rows: AccountRow[]): string[] {
  return rows.flatMap((row) =>
    row.children === undefined ? [] : [row.key, ...parentKeys(row.children)],
  );
}

function ChartOfAccountsContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const query = useAccounts();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [saved, setSaved] = useState(false);
  // Headers the User folded. Remembering the folded ones rather than the open ones keeps a
  // header that gains its first child, or appears after the page opened, open by default.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (query.isError) {
    return <Alert type="error" showIcon title={text.loadFailed} />;
  }
  if (query.data === undefined || me.data === undefined) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }

  const rows = toRows(query.data);
  const canCreate = can(me.data, 'account.create');
  const canUpdate = can(me.data, 'account.update');
  const open = (next: Editor) => {
    setSaved(false);
    setEditor(next);
  };

  const columns: TableColumnsType<AccountRow> = [
    { title: text.codeLabel, key: 'code', render: (_, { account }) => account.code },
    { title: text.nameLabel, key: 'name', render: (_, { account }) => account.name },
    {
      title: text.typeLabel,
      key: 'type',
      render: (_, { account }) => text.type[account.account_type],
    },
    {
      title: text.kindLabel,
      key: 'kind',
      render: (_, { account }) => (account.is_postable ? text.kind.detail : text.kind.header),
    },
    {
      title: text.statusLabel,
      key: 'status',
      render: (_, { account }) =>
        account.is_active ? <Tag color="success">{text.active}</Tag> : <Tag>{text.inactive}</Tag>,
    },
  ];
  if (canUpdate) {
    columns.push({
      title: text.actionsLabel,
      key: 'actions',
      render: (_, { account }) => (
        <Button
          size="small"
          onClick={() => {
            open({ mode: 'edit', account });
          }}
        >
          {text.edit}
        </Button>
      ),
    });
  }

  return (
    <Card
      title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>}
      extra={
        canCreate && (
          <Button
            type="primary"
            onClick={() => {
              open({ mode: 'create' });
            }}
          >
            {text.add}
          </Button>
        )
      }
    >
      {saved && (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.saved}
        />
      )}
      <Table<AccountRow>
        columns={columns}
        dataSource={rows}
        expandable={{
          expandedRowKeys: parentKeys(rows).filter((key) => !collapsed.has(key)),
          onExpand: (expanded, { key }) => {
            setCollapsed((current) => {
              const next = new Set(current);
              if (expanded) {
                next.delete(key);
              } else {
                next.add(key);
              }
              return next;
            });
          },
        }}
        pagination={false}
        locale={{ emptyText: text.empty }}
      />
      {editor !== null && (
        <AccountEditor
          key={editor.mode === 'edit' ? editor.account.id : 'new'}
          editing={editor.mode === 'edit' ? editor.account : undefined}
          tree={query.data}
          onClose={() => {
            setEditor(null);
          }}
          onSaved={() => {
            setEditor(null);
            setSaved(true);
          }}
        />
      )}
    </Card>
  );
}

interface AccountEditorProps {
  // Absent when a new Account is being added.
  editing: Account | undefined;
  tree: AccountTreeNode[];
  onClose: () => void;
  onSaved: () => void;
}

function AccountEditor({ editing, tree, onClose, onSaved }: AccountEditorProps) {
  const { token } = theme.useToken();
  const create = useCreateAccount();
  const update = useUpdateAccount();
  const mutation = editing === undefined ? create : update;
  const { control, handleSubmit, setError } = useForm<AccountFormValues>({
    resolver: zodResolver(accountFormSchema),
    mode: 'onTouched',
    defaultValues: editing === undefined ? newAccountValues() : accountValues(editing),
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (editing === undefined) {
        await create.mutateAsync(toCreateRequest(values));
      } else {
        await update.mutateAsync({ id: editing.id, body: toUpdateRequest(values, editing) });
      }
      onSaved();
    } catch (error) {
      if (error instanceof ServerValidationError) {
        for (const { field, message } of error.fields) {
          const name = accountFormFields.find((candidate) => candidate === field);
          if (name !== undefined) {
            setError(name, { message });
          }
        }
      }
    }
  });

  const unplacedErrors =
    mutation.error instanceof ServerValidationError
      ? mutation.error.fields.filter(
          ({ field }) => !accountFormFields.some((candidate) => candidate === field),
        )
      : [];
  const alertStyle = { marginBottom: token.marginMD };
  const title = editing === undefined ? text.addTitle : text.editTitle(editing.code);

  return (
    <Modal open title={title} onCancel={onClose} footer={null} destroyOnHidden>
      {mutation.error instanceof VersionConflictError && (
        <Alert type="warning" showIcon style={alertStyle} title={text.conflict} />
      )}
      {unplacedErrors.map(({ field, message }) => (
        <Alert
          key={field}
          type="error"
          showIcon
          style={alertStyle}
          title={`${field}: ${message}`}
        />
      ))}
      {mutation.isError &&
        !(mutation.error instanceof VersionConflictError) &&
        !(mutation.error instanceof ServerValidationError) && (
          <Alert type="error" showIcon style={alertStyle} title={text.saveFailed} />
        )}
      <Form layout="vertical" aria-label={title} onFinish={() => void onSubmit()} noValidate>
        <TextField control={control} name="code" label={text.codeLabel} />
        <TextField control={control} name="name" label={text.nameLabel} />
        <Field control={control} name="account_type" label={text.typeLabel}>
          {(field) => (
            <Radio.Group
              value={field.value}
              onChange={(event) => {
                // Radio values are untyped; map back to the option the User picked.
                const picked = accountTypes.find((type) => type === event.target.value);
                if (picked !== undefined) {
                  field.onChange(picked);
                }
              }}
              options={accountTypes.map((type) => ({ value: type, label: text.type[type] }))}
            />
          )}
        </Field>
        <Field control={control} name="is_postable" label={text.kindLabel}>
          {(field) => (
            <Radio.Group
              value={field.value}
              onChange={(event) => {
                field.onChange(event.target.value === true);
              }}
              options={[
                { value: false, label: text.kind.header },
                { value: true, label: text.kind.detail },
              ]}
            />
          )}
        </Field>
        <Field control={control} name="parent_id" label={text.parentLabel} htmlFor="account-parent">
          {(field) => (
            <Select
              id="account-parent"
              value={field.value}
              onChange={field.onChange}
              showSearch={{ optionFilterProp: 'label' }}
              options={[{ value: '', label: text.parentNone }, ...parentOptions(tree, editing)]}
            />
          )}
        </Field>
        <Field control={control} name="is_cost_center_required">
          {(field) => (
            <Checkbox
              checked={field.value}
              onChange={(event) => {
                field.onChange(event.target.checked);
              }}
            >
              {text.costCenterRequiredLabel}
            </Checkbox>
          )}
        </Field>
        {editing !== undefined && (
          <Field control={control} name="is_active">
            {(field) => (
              <Checkbox
                checked={field.value}
                onChange={(event) => {
                  field.onChange(event.target.checked);
                }}
              >
                {text.activeLabel}
              </Checkbox>
            )}
          </Field>
        )}
        <Flex justify="end" gap={token.marginSM}>
          <Button onClick={onClose}>{text.cancel}</Button>
          <Button type="primary" htmlType="submit" loading={mutation.isPending}>
            {text.submit}
          </Button>
        </Flex>
      </Form>
    </Modal>
  );
}

interface FieldProps<Name extends FieldPath<AccountFormValues>> {
  control: Control<AccountFormValues>;
  name: Name;
  label?: string;
  htmlFor?: string;
  children: (field: {
    value: AccountFormValues[Name];
    onChange: (value: AccountFormValues[Name]) => void;
  }) => ReactNode;
}

// Shows a field's error (local or from the server) below its input.
function Field<Name extends FieldPath<AccountFormValues>>({
  control,
  name,
  label,
  htmlFor,
  children,
}: FieldProps<Name>) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const help = fieldState.error?.message;
        return (
          <Form.Item
            label={label}
            {...(htmlFor === undefined ? {} : { htmlFor })}
            validateStatus={help === undefined ? '' : 'error'}
            help={help}
          >
            {children({ value: field.value, onChange: field.onChange })}
          </Form.Item>
        );
      }}
    />
  );
}

interface TextFieldProps {
  control: Control<AccountFormValues>;
  name: 'code' | 'name';
  label: string;
}

// The error is linked to its input with aria-describedby, so assistive technology (and
// the tests) read it as that field's description.
function TextField({ control, name, label }: TextFieldProps) {
  const id = `account-${name}`;
  const helpId = `${id}-help`;
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const help = fieldState.error?.message;
        return (
          <Form.Item
            label={label}
            htmlFor={id}
            validateStatus={help === undefined ? '' : 'error'}
            help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
          >
            <Input
              {...field}
              id={id}
              aria-invalid={help !== undefined}
              aria-describedby={help === undefined ? undefined : helpId}
            />
          </Form.Item>
        );
      }}
    />
  );
}
