import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Flex,
  Form,
  Modal,
  Radio,
  Select,
  Spin,
  Table,
  Tag,
  theme,
  type TableColumnsType,
} from 'antd';
import { getRouteApi } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { type Control, Controller, type FieldPath, useForm, useWatch } from 'react-hook-form';

import { Forbidden } from '../components/Forbidden';
import { TextField } from '../components/TextField';
import { RequirePermission } from '../components/RequirePermission';
import { SaveErrors } from '../components/SaveErrors';
import {
  useAccounts,
  useCreateAccount,
  useReportLines,
  useUpdateAccount,
} from '../hooks/useAccounts';
import { useMe } from '../hooks/useAuth';
import {
  type AccountFormValues,
  accountFormFields,
  accountFormSchemaFor,
  accountTypes,
  accountValues,
  findReportLine,
  newAccountValues,
  parentOptions,
  reportLineOptions,
  toCreateRequest,
  toUpdateRequest,
} from '../lib/accountForm';
import type { Account, AccountTreeNode, ReportLine } from '../lib/api/client';
import { AccountMappedError, PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { placeServerErrors } from '../lib/serverErrors';
import { can } from '../lib/permissions';

const text = messages.accounts;
const route = getRouteApi('/shell/finance/accounts');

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
  const search = route.useSearch();
  const navigate = route.useNavigate();
  // The editor always places an Account in the whole chart, even while the list is filtered.
  const chart = useAccounts();
  const listed = useAccounts({ unmapped: search.unmapped });
  const catalog = useReportLines();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [saved, setSaved] = useState(false);
  // Headers the User folded. Remembering the folded ones rather than the open ones keeps a
  // header that gains its first child, or appears after the page opened, open by default.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  if (listed.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (listed.isError || chart.isError || catalog.isError) {
    return <Alert type="error" showIcon title={text.loadFailed} />;
  }
  if (
    listed.data === undefined ||
    chart.data === undefined ||
    catalog.data === undefined ||
    me.data === undefined
  ) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }

  const rows = toRows(listed.data);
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
      title: text.reportLineLabel,
      key: 'report_line',
      render: (_, { account }) => <ReportLineCell account={account} catalog={catalog.data} />,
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
      <Checkbox
        style={{ marginBottom: token.marginMD }}
        checked={search.unmapped}
        onChange={(event) => {
          void navigate({ search: { unmapped: event.target.checked } });
        }}
      >
        {text.unmapped}
      </Checkbox>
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
        locale={{ emptyText: search.unmapped ? text.emptyUnmapped : text.empty }}
      />
      {editor !== null && (
        <AccountEditor
          key={editor.mode === 'edit' ? editor.account.id : 'new'}
          editing={editor.mode === 'edit' ? editor.account : undefined}
          tree={chart.data}
          catalog={catalog.data}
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

function ReportLineCell({ account, catalog }: { account: Account; catalog: ReportLine[] }) {
  if (!account.is_postable) {
    return null;
  }
  const line = findReportLine(catalog, account.report_line);
  return line === undefined ? <Tag color="warning">{text.unmapped}</Tag> : line.label;
}

interface AccountEditorProps {
  // Absent when a new Account is being added.
  editing: Account | undefined;
  tree: AccountTreeNode[];
  catalog: ReportLine[];
  onClose: () => void;
  onSaved: () => void;
}

function AccountEditor({ editing, tree, catalog, onClose, onSaved }: AccountEditorProps) {
  const { token } = theme.useToken();
  const create = useCreateAccount();
  const update = useUpdateAccount();
  const mutation = editing === undefined ? create : update;
  const { control, handleSubmit, setError, setValue } = useForm<AccountFormValues>({
    resolver: zodResolver(accountFormSchemaFor(editing)),
    mode: 'onTouched',
    defaultValues: editing === undefined ? newAccountValues() : accountValues(editing),
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (editing === undefined) {
        await create.mutateAsync(toCreateRequest(values, catalog));
      } else {
        await update.mutateAsync({
          id: editing.id,
          body: toUpdateRequest(values, editing, catalog),
        });
      }
      onSaved();
    } catch (error) {
      placeServerErrors(error, accountFormFields, setError);
    }
  });

  const title = editing === undefined ? text.addTitle : text.editTitle(editing.code);
  const [accountType, isPostable] = useWatch({ control, name: ['account_type', 'is_postable'] });

  return (
    <Modal open title={title} onCancel={onClose} footer={null} destroyOnHidden>
      {mutation.error instanceof AccountMappedError ? (
        <Alert type="error" showIcon style={{ marginBottom: token.marginMD }} title={text.mapped} />
      ) : (
        <SaveErrors
          error={mutation.error}
          fields={accountFormFields}
          conflictMessage={text.conflict}
          failedMessage={text.saveFailed}
        />
      )}
      <Form layout="vertical" aria-label={title} onFinish={() => void onSubmit()} noValidate>
        <TextField control={control} idPrefix="account" name="code" label={text.codeLabel} />
        <TextField control={control} idPrefix="account" name="name" label={text.nameLabel} />
        <Field control={control} name="account_type" label={text.typeLabel}>
          {(field) => (
            <Radio.Group
              value={field.value}
              onChange={(event) => {
                // Radio values are untyped; map back to the option the User picked.
                const picked = accountTypes.find((type) => type === event.target.value);
                if (picked !== undefined) {
                  field.onChange(picked);
                  // A Report Line belongs to one type, so a new type starts over.
                  setValue('report_line', '');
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
        {isPostable && (
          <Field
            control={control}
            name="report_line"
            label={text.reportLineLabel}
            htmlFor="account-report-line"
          >
            {(field) => (
              <Select
                id="account-report-line"
                value={field.value === '' ? null : field.value}
                onChange={field.onChange}
                showSearch={{ optionFilterProp: 'label' }}
                options={reportLineOptions(catalog, accountType)}
              />
            )}
          </Field>
        )}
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
