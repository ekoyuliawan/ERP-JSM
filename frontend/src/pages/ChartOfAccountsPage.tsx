import { zodResolver } from '@hookform/resolvers/zod';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning';
import {
  Alert,
  Button,
  Checkbox,
  Form,
  Radio,
  Select,
  Table,
  theme,
  type TableColumnsType,
  type TableProps,
} from 'antd';
import { getRouteApi } from '@tanstack/react-router';
import { type ComponentProps, type ReactNode, useState } from 'react';
import {
  type Control,
  Controller,
  type FieldPath,
  type RefCallBack,
  useWatch,
} from 'react-hook-form';

import { ActiveStatus } from '../components/ActiveStatus';
import { FilterRow } from '../components/FilterRow';
import { Forbidden } from '../components/Forbidden';
import { textColumn } from '../components/listColumns';
import { LoadFailed } from '../components/LoadFailed';
import {
  type MasterFieldsProps,
  type MasterForm,
  MasterRecordDialog,
} from '../components/MasterRecordDialog';
import { NoData, Page } from '../components/Page';
import { codeClass, mutedRowClass, pageTableLook, rowActionClass } from '../components/pageTable';
import { RequirePermission } from '../components/RequirePermission';
import { StatusLabel } from '../components/StatusLabel';
import { TextField } from '../components/TextField';
import { accountApi, useAccounts, useReportLines } from '../hooks/useAccounts';
import { useMe } from '../hooks/useAuth';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { useScrollRegion } from '../hooks/useScrollRegion';
import {
  type AccountFormValues,
  accountFormFields,
  accountFormSchemaFor,
  mayStayUnmapped,
  accountTypes,
  accountValues,
  findReportLine,
  newAccountValues,
  parentOptions,
  reportLineOptions,
  toCreateRequest,
  toUpdateRequest,
} from '../lib/accountForm';
import type {
  Account,
  AccountTreeNode,
  CreateAccountRequest,
  ReportLine,
  UpdateAccountRequest,
} from '../lib/api/client';
import { AccountMappedError, PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { hasOwnData } from '../lib/queryState';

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

type ExpandIcon = NonNullable<NonNullable<TableProps<AccountRow>['components']>['ExpandIcon']>;

/**
 * The button that folds and unfolds a header, naming its Account: AntD's own gives every row the
 * same name. It keeps AntD's classes, so it looks and lines up as before.
 */
function AccountExpandIcon(props: ComponentProps<ExpandIcon>) {
  const icon = `${props.prefixCls}-row-expand-icon`;
  // A row without children only keeps the room of the button. The table has no expand-all one.
  if (props.type !== 'row' || !props.expandable) {
    return <span className={`${icon} ${icon}-spaced`} />;
  }
  const { record, expanded, onClick } = props;
  const name = messages.documentForm.refLabel(record.account.code, record.account.name);
  return (
    <button
      type="button"
      className={`${icon} ${icon}-${expanded ? 'expanded' : 'collapsed'}`}
      aria-label={expanded ? text.collapseRow(name) : text.expandRow(name)}
      aria-expanded={expanded}
      onClick={onClick}
    />
  );
}

const tableComponents = { ExpandIcon: AccountExpandIcon };

function ChartOfAccountsContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  // The editor always places an Account in the whole chart, even while the list is filtered.
  const chart = useAccounts();
  const listed = useAccounts({ unmapped: search.unmapped });
  const catalog = useReportLines();
  const scrollRegion = useScrollRegion(text.title);
  const loads = [
    { query: listed, failure: useLoadFailure(listed) },
    { query: chart, failure: useLoadFailure(chart) },
    { query: catalog, failure: useLoadFailure(catalog) },
  ];
  const [editor, setEditor] = useState<Editor | null>(null);
  const [saved, setSaved] = useState(false);
  // Headers the User folded. Remembering the folded ones rather than the open ones keeps a
  // header that gains its first child, or appears after the page opened, open by default.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  if (listed.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }

  const failed = loads.filter(({ failure }) => failure !== null).map(({ query }) => query);
  const rows = listed.data === undefined ? undefined : toRows(listed.data);
  // The dialog places an Account in the whole chart, under a line of the catalog.
  const editable = chart.data !== undefined && catalog.data !== undefined;
  // A tree with a part still missing says so; what was loaded before stays beside the message.
  const complete = editable && hasOwnData(listed);
  const canCreate = can(me.data, 'account.create');
  const canUpdate = can(me.data, 'account.update');
  const open = (next: Editor) => {
    setSaved(false);
    setEditor(next);
  };

  const columns: TableColumnsType<AccountRow> = [
    {
      title: text.codeLabel,
      key: 'code',
      render: (_, { account }) => <span className={codeClass}>{account.code}</span>,
    },
    textColumn<AccountRow>('name', text.nameLabel, ({ account }) => account.name),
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
      render: (_, { account }) => <ReportLineCell account={account} catalog={catalog.data ?? []} />,
    },
    {
      title: text.statusLabel,
      key: 'status',
      render: (_, { account }) => <ActiveStatus active={account.is_active} text={text} />,
    },
  ];
  if (canUpdate) {
    columns.push({
      title: text.actionsLabel,
      key: 'actions',
      fixed: 'end',
      render: (_, { account }) => (
        <Button
          type="link"
          className={rowActionClass}
          aria-label={messages.masterRecords.editRow(
            messages.documentForm.refLabel(account.code, account.name),
          )}
          disabled={!editable}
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
    <Page
      title={text.title}
      actions={
        canCreate && (
          <Button
            type="primary"
            icon={<PlusIcon aria-hidden />}
            disabled={!editable}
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
      <FilterRow>
        <Checkbox
          checked={search.unmapped}
          onChange={(event) => {
            void navigate({ search: { unmapped: event.target.checked } });
          }}
        >
          {text.unmapped}
        </Checkbox>
      </FilterRow>
      {failed.length > 0 && (
        <LoadFailed
          message={text.loadFailed}
          retry={failed}
          style={{ marginBottom: token.marginMD }}
        />
      )}
      {(complete || failed.length === 0) && (
        <div ref={scrollRegion}>
          <Table<AccountRow>
            columns={columns}
            dataSource={complete && rows !== undefined ? rows : []}
            loading={!complete}
            scroll={{ x: 'max-content' }}
            {...pageTableLook}
            components={tableComponents}
            rowClassName={({ account }) => (account.is_active ? '' : mutedRowClass)}
            expandable={{
              expandedRowKeys: parentKeys(rows ?? []).filter((key) => !collapsed.has(key)),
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
            locale={{
              emptyText: complete && (
                <NoData filtered={search.unmapped}>
                  {search.unmapped ? text.emptyUnmapped : text.empty}
                </NoData>
              ),
            }}
          />
        </div>
      )}
      {editor !== null && catalog.data !== undefined && (
        <MasterRecordDialog
          key={editor.mode === 'edit' ? editor.account.id : 'new'}
          form={accountsMaster(catalog.data)}
          record={editor.mode === 'edit' ? editor.account : undefined}
          onClose={() => {
            setEditor(null);
          }}
          onSaved={() => {
            setEditor(null);
            setSaved(true);
          }}
        />
      )}
    </Page>
  );
}

function ReportLineCell({ account, catalog }: { account: Account; catalog: ReportLine[] }) {
  if (!account.is_postable) {
    return null;
  }
  const line = findReportLine(catalog, account.report_line);
  return line === undefined ? (
    <StatusLabel Icon={WarningIcon} tone="submitted">
      {text.unmapped}
    </StatusLabel>
  ) : (
    line.label
  );
}

/**
 * The Account dialog of the master module. Unlike other masters an Account's code may change,
 * and an Account still mapped in Pemetaan Akun is explained rather than listed as a field error.
 */
function accountsMaster(
  catalog: ReportLine[],
): MasterForm<
  Account,
  AccountFormValues,
  CreateAccountRequest,
  Omit<UpdateAccountRequest, 'version'>
> {
  return {
    entity: 'accounts',
    api: accountApi,
    text,
    idPrefix: 'account',
    codeLocked: false,
    resolver: (editing) => zodResolver(accountFormSchemaFor(editing)),
    defaults: (editing) => (editing === undefined ? newAccountValues() : accountValues(editing)),
    fields: accountFormFields,
    toCreate: (values) => toCreateRequest(values, catalog),
    toUpdate: (values, account) => toUpdateRequest(values, account, catalog),
    Fields: AccountFields,
    explain: (error) => (error instanceof AccountMappedError ? <MappedAlert /> : null),
  };
}

function MappedAlert() {
  const { token } = theme.useToken();
  return (
    <Alert type="error" showIcon style={{ marginBottom: token.marginMD }} title={text.mapped} />
  );
}

/** Everything but the code and status: the chart and catalog are already loaded by the page. */
function AccountFields({
  form: { control, setValue },
  record: editing,
}: MasterFieldsProps<Account, AccountFormValues>) {
  const tree = useAccounts().data ?? [];
  const catalog = useReportLines().data ?? [];
  const [accountType, isPostable] = useWatch({ control, name: ['account_type', 'is_postable'] });
  return (
    <>
      <TextField control={control} idPrefix="account" name="name" label={text.nameLabel} required />
      <Field control={control} name="account_type" label={text.typeLabel} required>
        {(field) => (
          <Radio.Group
            ref={choiceOf(field.ref)}
            aria-label={text.typeLabel}
            aria-required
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
            ref={choiceOf(field.ref)}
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
          required={!mayStayUnmapped(editing)}
        >
          {(field) => (
            <Select
              ref={field.ref}
              id="account-report-line"
              aria-required={!mayStayUnmapped(editing)}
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
            ref={field.ref}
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
            ref={field.ref}
            checked={field.value}
            onChange={(event) => {
              field.onChange(event.target.checked);
            }}
          >
            {text.costCenterRequiredLabel}
          </Checkbox>
        )}
      </Field>
    </>
  );
}

/** A radio group takes no focus itself: its chosen radio does, or the first one. */
function choiceOf(ref: RefCallBack) {
  return (group: HTMLDivElement | null) => {
    ref(group?.querySelector('input:checked') ?? group?.querySelector('input'));
  };
}

interface FieldProps<Name extends FieldPath<AccountFormValues>> {
  control: Control<AccountFormValues>;
  name: Name;
  label?: string;
  htmlFor?: string;
  required?: boolean;
  children: (field: {
    value: AccountFormValues[Name];
    onChange: (value: AccountFormValues[Name]) => void;
    ref: RefCallBack;
  }) => ReactNode;
}

// Shows a field's error (local or from the server) below its input.
function Field<Name extends FieldPath<AccountFormValues>>({
  control,
  name,
  label,
  htmlFor,
  required = false,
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
            required={required}
            {...(htmlFor === undefined ? {} : { htmlFor })}
            validateStatus={help === undefined ? '' : 'error'}
            help={help}
          >
            {children({ value: field.value, onChange: field.onChange, ref: field.ref })}
          </Form.Item>
        );
      }}
    />
  );
}
