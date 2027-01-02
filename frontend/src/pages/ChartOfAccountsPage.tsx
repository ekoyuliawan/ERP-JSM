import { zodResolver } from '@hookform/resolvers/zod';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning';
import {
  Alert,
  Button,
  Checkbox,
  ConfigProvider,
  Flex,
  Form,
  Radio,
  Table,
  theme,
  type TableColumnsType,
} from 'antd';
import { getRouteApi } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { type Control, type FieldPath, type RefCallBack, useWatch } from 'react-hook-form';

import { AccountExpandIcon, accountTreeClass } from '../components/AccountExpandIcon';
import { ActiveStatus } from '../components/ActiveStatus';
import { ListSearch } from '../components/ListSearch';
import { Forbidden } from '../components/Forbidden';
import { PageBar } from '../components/PageBar';
import { LoadFailed } from '../components/LoadFailed';
import {
  type MasterFieldsProps,
  type MasterForm,
  MasterRecordDialog,
} from '../components/MasterRecordDialog';
import { ListNotices } from '../components/MasterList';
import { tableContent } from '../components/LoadOutline';
import { NoData, Page } from '../components/Page';
import {
  actionsColumnClass,
  codeClass,
  mutedRowClass,
  pageTableLook,
  rowActionClass,
} from '../components/pageTable';
import { ReportName } from '../components/ReportTable';
import { ReportSheet, growClass } from '../components/ReportSheet';
import { RequirePermission } from '../components/RequirePermission';
import { ResultAnnouncement } from '../components/ResultAnnouncement';
import { StatusLabel } from '../components/StatusLabel';
import { SuccessAnnouncement } from '../components/SuccessMessage';
import { TextField } from '../components/TextField';
import { usePageHelp } from '../hooks/useScreenShortcuts';
import { accountApi, useAccounts, useReportLines } from '../hooks/useAccounts';
import { useMe } from '../hooks/useAuth';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { usePrinting } from '../hooks/usePrinting';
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
import { accountWord, searchAccounts } from '../lib/accountSearch';
import type {
  Account,
  AccountTreeNode,
  CreateAccountRequest,
  ReportLine,
  UpdateAccountRequest,
} from '../lib/api/client';
import { AccountMappedError, PermissionDeniedError } from '../lib/api/errors';
import { Controller } from '../lib/formController';
import { messages } from '../lib/messages';
import { scrollWorkToTop } from '../lib/pageScroller';
import { can } from '../lib/permissions';
import { hasOwnData } from '../lib/queryState';
import { SelectInput } from '../components/SelectInput';
import { listBarTheme, treeIndent } from '../theme';

const text = messages.accounts;
const route = getRouteApi('/shell/finance/accounts');
const noKeys: ReadonlySet<string> = new Set();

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

function accountById(nodes: AccountTreeNode[], id: string): Account | undefined {
  for (const { account, children } of nodes) {
    const found = account.id === id ? account : accountById(children, id);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

function countPostable(nodes: AccountTreeNode[]): number {
  return nodes.reduce(
    (sum, { account, children }) => sum + (account.is_postable ? 1 : 0) + countPostable(children),
    0,
  );
}

function parentKeys(rows: AccountRow[]): string[] {
  return rows.flatMap((row) =>
    row.children === undefined ? [] : [row.key, ...parentKeys(row.children)],
  );
}

function ChartOfAccountsContent() {
  usePageHelp(messages.help.account);
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  // The editor always places an Account in the whole chart, even while the list is filtered.
  const chart = useAccounts();
  const listed = useAccounts({ unmapped: search.unmapped });
  const catalog = useReportLines();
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
  // While searching every branch of the result is open, and one folded there is folded for that
  // word only, so the folds above come back when the search is cleared.
  const word = accountWord(search.q);
  const [searchFolds, setSearchFolds] = useState({ of: '', keys: noKeys });
  const searched = `${String(search.unmapped)} ${word}`;
  // Forgotten while drawing, as soon as what is searched changes, so the same word typed again
  // does not come back folded.
  if (searchFolds.of !== searched) {
    setSearchFolds({ of: searched, keys: noKeys });
  }
  const folded = word === '' ? collapsed : searchFolds.keys;
  const printing = usePrinting();
  const setFolded = (keys: ReadonlySet<string>) => {
    if (word === '') {
      setCollapsed(keys);
    } else {
      setSearchFolds({ of: searched, keys });
    }
  };

  if (listed.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }

  const failed = loads.filter(({ failure }) => failure !== null).map(({ query }) => query);
  const found = listed.data === undefined ? undefined : searchAccounts(listed.data, word);
  const rows = found === undefined ? undefined : toRows(found.nodes);
  const parents = parentKeys(rows ?? []);
  const typed = search.q.trim();
  const empty =
    word === ''
      ? search.unmapped
        ? text.emptyUnmapped
        : text.empty
      : (search.unmapped ? text.noMatchUnmapped : text.noMatch)(typed);
  // The dialog places an Account in the whole chart, under a line of the catalog.
  const editable = chart.data !== undefined && catalog.data !== undefined;
  // A tree with a part still missing says so; what was loaded before stays beside the message.
  const complete = editable && hasOwnData(listed);
  // Under "Belum dipetakan" the headers are there only to say where an Akun stands.
  const total =
    found === undefined ? 0 : search.unmapped ? countPostable(found.nodes) : found.count;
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
    {
      title: text.nameLabel,
      key: 'name',
      className: growClass,
      render: (_, { account }) => <ReportName>{account.name}</ReportName>,
    },
    {
      title: text.typeLabel,
      key: 'type',
      render: (_, { account }) => text.type[account.account_type],
    },
    {
      title: text.kindLabel,
      key: 'kind',
      // One line on paper too, where Nama would otherwise take the room.
      onCell: () => ({ style: { whiteSpace: 'nowrap' } }),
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
      className: actionsColumnClass,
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
      fill
      title={text.title}
      search={
        <ListSearch
          id="account-search"
          list={text.title}
          placeholder={text.searchPlaceholder}
          word={search.q}
          onSearch={(q) => {
            void navigate({ search: (prev) => ({ ...prev, q }), replace: true });
            scrollWorkToTop();
          }}
        />
      }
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
      <SuccessAnnouncement message={saved ? text.saved : undefined} />
      <ConfigProvider theme={listBarTheme}>
        <PageBar
          choices={[
            search.unmapped && text.unmapped,
            word !== '' &&
              messages.documentList.filterValue(
                messages.documentList.searchLabel(text.title),
                typed,
              ),
          ]}
        >
          <Checkbox
            checked={search.unmapped}
            onChange={(event) => {
              void navigate({
                search: (prev) => ({ ...prev, unmapped: event.target.checked }),
              });
            }}
          >
            {text.unmapped}
          </Checkbox>
          <Flex gap="small">
            <Button
              disabled={word !== '' || parents.length === 0}
              onClick={() => {
                setCollapsed(new Set(parents));
              }}
            >
              {text.collapseAll}
            </Button>
            <Button
              disabled={word !== '' || parents.length === 0}
              onClick={() => {
                setCollapsed(new Set());
              }}
            >
              {text.expandAll}
            </Button>
          </Flex>
        </PageBar>
      </ConfigProvider>
      {/* With nothing to show it stands where a list's failure does, in the middle. */}
      {failed.length > 0 &&
        (complete ? (
          <ListNotices>
            <LoadFailed message={text.loadFailed} retry={failed} />
          </ListNotices>
        ) : (
          <LoadFailed
            centered
            message={text.loadFailed}
            retry={failed}
            style={{ padding: token.paddingXS }}
          />
        ))}
      {(complete || failed.length === 0) && (
        <ReportSheet label={text.title}>
          <Table<AccountRow>
            columns={columns}
            {...tableContent(
              { dataSource: complete ? rows : undefined, loading: !complete },
              <NoData filtered={search.unmapped || word !== ''} quoting>
                {empty}
              </NoData>,
            )}
            scroll={{ x: true }}
            {...pageTableLook}
            className={`${pageTableLook.className} ${accountTreeClass}`}
            components={{ ExpandIcon: AccountExpandIcon }}
            rowClassName={({ account }) => (account.is_active ? '' : mutedRowClass)}
            expandable={{
              indentSize: treeIndent,
              // Paper has every Akun, closed on screen or not (#754).
              expandedRowKeys: parents.filter((key) => printing || !folded.has(key)),
              onExpand: (expanded, { key }) => {
                const next = new Set(folded);
                if (expanded) {
                  next.delete(key);
                } else {
                  next.add(key);
                }
                setFolded(next);
              },
            }}
            pagination={false}
          />
        </ReportSheet>
      )}
      <ResultAnnouncement
        query={{
          // Nothing is said of a tree that is not on the page.
          data: complete ? { total } : undefined,
          isError: listed.isError,
          isFetching: listed.isFetching,
          isPlaceholderData: listed.isPlaceholderData,
        }}
        total={text.total}
        empty={empty}
      />
      {editor !== null && catalog.data !== undefined && (
        <MasterRecordDialog
          key={editor.mode === 'edit' ? editor.account.id : 'new'}
          form={accountsMaster(catalog.data)}
          record={
            editor.mode === 'edit'
              ? (accountById(chart.data ?? [], editor.account.id) ?? editor.account)
              : undefined
          }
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
    <StatusLabel Icon={WarningIcon} tone="attention">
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
            aria-invalid={field.invalid}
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
            aria-invalid={field.invalid}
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
            <SelectInput
              ref={field.ref}
              id="account-report-line"
              aria-required={!mayStayUnmapped(editing)}
              aria-invalid={field.invalid}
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
          <SelectInput
            ref={field.ref}
            id="account-parent"
            aria-invalid={field.invalid}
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
    invalid: boolean;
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
            {children({
              value: field.value,
              onChange: field.onChange,
              ref: field.ref,
              invalid: help !== undefined,
            })}
          </Form.Item>
        );
      }}
    />
  );
}
