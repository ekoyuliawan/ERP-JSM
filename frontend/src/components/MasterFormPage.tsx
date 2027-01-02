import { PencilSimpleIcon } from '@phosphor-icons/react/dist/csr/PencilSimple';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { useOneSave } from '../hooks/useOneSave';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { Button, Card, ConfigProvider, Divider, Flex, Form, Input, theme, Typography } from 'antd';
import { type ComponentType, useState } from 'react';
import { type Path, useForm } from 'react-hook-form';

import { useFocusFirstEmpty } from '../hooks/useFocusFirstEmpty';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { useSaveMasterRecord } from '../hooks/useMasterRecords';
import { usePageSubject } from '../hooks/usePageSubject';
import { useRememberOpened } from '../hooks/useRememberOpened';
import { useSaveKeys } from '../hooks/useSaveKeys';
import { usePageHelp } from '../hooks/useScreenShortcuts';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { Customer, Permission } from '../lib/api/client';
import { NotFoundError, PermissionDeniedError, VersionConflictError } from '../lib/api/errors';
import { focusFirstError } from '../lib/errorFocus';
import { type MasterValues, codeAndStatusControl, pageControl } from '../lib/masterRecords';
import { messages } from '../lib/messages';
import { placeServerErrors } from '../lib/serverErrors';
import type { Destination } from '../lib/sourceDocuments';
import { masterPageTheme } from '../theme';
import { CardColumns } from './CardColumns';
import { CheckboxField } from './CheckboxField';
import styles from './DocumentFormPage.module.css';
import { Forbidden } from './Forbidden';
import { FormBar } from './FormBar';
import own from './MasterFormPage.module.css';
import type { PermissionResource, MasterSearch } from './MasterList';
import type {
  MasterDialogText,
  MasterFieldsProps,
  MasterForm,
  MasterRecord,
} from './MasterRecordDialog';
import { Page } from './Page';
import { PaperValue } from './PaperValue';
import { ReloadableConflict } from './ReloadableConflict';
import { requiredMark } from './RequiredMark';
import { RequirePermission } from './RequirePermission';
import { SaveErrors } from './SaveErrors';
import { TextField } from './TextField';
import { TrailSteps } from './TrailSteps';
import { Loading, Unavailable } from './Unavailable';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';

const text = messages.masterPage;

/** A record with a page of its own, which says who made it and who last changed it. */
export interface TrackedRecord extends MasterRecord {
  code: string;
  created_at: string;
  created_by: Customer['created_by'];
  updated_at: string;
  updated_by: Customer['updated_by'];
}

/** The texts of a master's page, from its own messages. */
export interface MasterPageText extends MasterDialogText {
  statusLabel: string;
  codeLabel: string;
  codeFixed: string;
  nameLabel: string;
  loadFailed: string;
  notFound: string;
  backToList: string;
  saved: string;
}

interface PageValues extends MasterValues {
  name: string;
}

export interface RecordQuery<Record> {
  queryKey: readonly string[];
  queryFn: () => Promise<Record>;
  retry: false;
}

/** What a master declares about the page its records are added and changed on. */
export interface MasterPageDeclaration<
  Record extends TrackedRecord,
  Values extends PageValues,
  Create,
  Update,
> extends Pick<
  MasterForm<Record, Values, Create, Update>,
  'entity' | 'api' | 'idPrefix' | 'resolver' | 'fields' | 'toCreate' | 'toUpdate'
> {
  text: MasterPageText;
  /** What a new record starts from, or an existing record's own values. */
  defaults: (record: Record | undefined) => Values;
  /** The Kode and Nama: the form opens on the first that is empty, or on the Nama of a record. */
  opening: readonly [Path<Values>, Path<Values>];
  /** The resource of its Permissions: `<resource>.create` and `.update` open the pages. */
  permissions: PermissionResource<Permission>;
  /** The master's list, as `search` filtered it. */
  list: (search: MasterSearch | undefined) => Destination;
  /** How one record is read by its id. */
  record: (id: string) => RecordQuery<Record>;
  /** The fields of Identitas under the Kode and Nama. */
  Identity: ComponentType<MasterFieldsProps<Record, Values>>;
  /** The fields of Penagihan. */
  Billing: ComponentType<MasterFieldsProps<Record, Values>>;
  /** What else can be done with a record, beside the title of its page. */
  Actions?: ComponentType<{ record: Record }>;
  /** Figures of a record that are not saved with it, such as what it owes, above its Riwayat. */
  Figures?: ComponentType<{ record: Record }>;
}

interface PageProps<Record extends TrackedRecord, Values extends PageValues, Create, Update> {
  page: MasterPageDeclaration<Record, Values, Create, Update>;
}

/** The page that adds a record. */
export function NewMasterPage<
  Record extends TrackedRecord,
  Values extends PageValues,
  Create,
  Update,
>({ page }: PageProps<Record, Values, Create, Update>) {
  return (
    <RequirePermission permission={`${page.permissions}.create`}>
      <MasterRecordForm page={page} />
    </RequirePermission>
  );
}

/** The page that changes the record with `id`. */
export function EditMasterPage<
  Record extends TrackedRecord,
  Values extends PageValues,
  Create,
  Update,
>({ page, id }: PageProps<Record, Values, Create, Update> & { id: string }) {
  return (
    <RequirePermission permission={`${page.permissions}.update`}>
      <LoadedRecord key={id} page={page} id={id} />
    </RequirePermission>
  );
}

function LoadedRecord<Record extends TrackedRecord, Values extends PageValues, Create, Update>({
  page,
  id,
}: PageProps<Record, Values, Create, Update> & { id: string }) {
  const query = useQuery(page.record(id));
  const failure = useLoadFailure(query);
  // Counts the Muat ulang that went through: each starts the form over from what it loaded.
  const [reloads, setReloads] = useState(0);
  const listSearch = useListSearch();
  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const gone = query.error instanceof NotFoundError;
  const title = page.text.editTitle(query.data?.code ?? '').trim();
  if (gone || (query.data === undefined && failure !== null)) {
    return (
      <Unavailable
        title={title}
        framed
        message={gone ? page.text.notFound : page.text.loadFailed}
        retry={gone ? [] : [query]}
        back={page.list(listSearch)}
        backLabel={page.text.backToList}
      />
    );
  }
  if (query.data === undefined) {
    return <Loading title={title} framed />;
  }
  return (
    <MasterRecordForm
      key={reloads}
      page={page}
      record={query.data}
      reloading={query.isFetching}
      onReload={async () => {
        // A load that fails keeps what was typed, and the message with its button.
        const { isSuccess } = await query.refetch();
        if (isSuccess) {
          setReloads((count) => count + 1);
        }
      }}
    />
  );
}

/** The list the page was opened from, as it was filtered; none when it was not opened from one. */
function useListSearch(): MasterSearch | undefined {
  const { history: visited } = useRouter();
  const [search] = useState(() => visited.location.state.listSearch);
  return search;
}

interface MasterRecordFormProps<
  Record extends TrackedRecord,
  Values extends PageValues,
  Create,
  Update,
> extends PageProps<Record, Values, Create, Update> {
  /** The record to change; a new one when left out. */
  record?: Record;
  reloading?: boolean;
  onReload?: () => Promise<void>;
}

function MasterRecordForm<Record extends TrackedRecord, Values extends PageValues, Create, Update>({
  page,
  record,
  reloading = false,
  onReload,
}: MasterRecordFormProps<Record, Values, Create, Update>) {
  const { token } = theme.useToken();
  const { idPrefix, Identity, Billing, Actions, Figures } = page;
  usePageHelp(messages.help.master);
  const navigate = useNavigate();
  const listSearch = useListSearch();
  const { create, update } = useSaveMasterRecord(page.entity, page.api);
  const saving = record === undefined ? create : update;
  // What the input on screen started from, its version included. Newer data takes its place only
  // while nothing is unsaved: a save then sends the version the edit started from, so what someone
  // else saved meanwhile is reported as a conflict instead of being overwritten.
  const [start, setStart] = useState(record);
  const form = useForm<Values>({
    resolver: page.resolver(start),
    mode: 'onTouched',
    shouldFocusError: false,
    values: page.defaults(start),
  });
  const { control, handleSubmit, setError, setFocus, formState } = form;
  if (!formState.isDirty && record !== undefined && start?.version !== record.version) {
    setStart(record);
  }
  const unsaved = useUnsavedChanges(formState.isDirty);
  const [code, name] = page.opening;
  // The code of a record that exists cannot be typed in.
  useFocusFirstEmpty(form, record === undefined ? [code, name] : [name]);

  const save = async (values: Values) => {
    try {
      if (start === undefined) {
        await create.mutateAsync(page.toCreate(values));
      } else if (page.toUpdate !== undefined) {
        await update.mutateAsync({ record: start, body: page.toUpdate(values, start) });
      }
      // A User who is leaving, or has left while this saved, goes where they chose.
      if (!unsaved.saved()) {
        void navigate({
          ...page.list(listSearch),
          ignoreBlocker: true,
          state: { notice: page.text.saved },
        });
      }
    } catch (error) {
      placeServerErrors(error, page.fields, setError);
    }
  };
  const submit = useOneSave(
    handleSubmit(save, (errors) => {
      focusFirstError(errors, page.fields, setFocus);
    }),
  );
  useSaveKeys({ save: submit });

  const title = record === undefined ? page.text.addTitle : page.text.editTitle(record.code);
  usePageSubject(title);
  useRememberOpened(record?.id, record?.name);
  const codeId = `${idPrefix}-code`;
  const shared = codeAndStatusControl(control);
  return (
    <Page
      title={title}
      paper={false}
      {...(record !== undefined &&
        Actions !== undefined && { actions: <Actions record={record} /> })}
    >
      <span data-no-buttons-on-paper hidden />
      <UnsavedChangesDialog changes={unsaved} title={messages.unsavedChanges.discardTitle(title)} />
      {saving.error instanceof VersionConflictError ? (
        <ReloadableConflict
          failure={saving.error}
          message={messages.changedBy(
            page.text.conflict,
            // Only once the latest version is in: the one in hand names who saved before.
            record !== undefined && start !== undefined && record.version > start.version
              ? record.updated_by.name
              : undefined,
          )}
          reloading={reloading}
          onReload={() => onReload?.()}
          losesInput={formState.isDirty}
        />
      ) : (
        <SaveErrors
          error={saving.error}
          fields={page.fields}
          conflictMessage={page.text.conflict}
          failedMessage={page.text.saveFailed}
        />
      )}
      <Form
        layout="vertical"
        requiredMark={requiredMark}
        aria-label={title}
        onFinish={submit}
        noValidate
        className={styles.form ?? ''}
      >
        <ConfigProvider theme={masterPageTheme}>
          <CardColumns
            aside={
              record !== undefined && (
                <>
                  {Figures !== undefined && <Figures record={record} />}
                  <History record={record} />
                </>
              )
            }
          >
            <Card className={own.card ?? ''}>
              <h2 className={own.heading}>{text.identity}</h2>
              <Flex gap={token.marginSM} wrap>
                <div className={own.code}>
                  {record === undefined ? (
                    <TextField
                      control={shared}
                      idPrefix={idPrefix}
                      name="code"
                      label={page.text.codeLabel}
                      required
                      extra={messages.masterRecords.codeLater}
                    />
                  ) : (
                    <Form.Item
                      label={page.text.codeLabel}
                      htmlFor={codeId}
                      extra={page.text.codeFixed}
                    >
                      <Input id={codeId} value={record.code} disabled />
                      <PaperValue value={record.code} />
                    </Form.Item>
                  )}
                </div>
                <div className={own.name}>
                  <TextField
                    control={pageControl(control)}
                    idPrefix={idPrefix}
                    name="name"
                    label={page.text.nameLabel}
                    required
                  />
                </div>
                {/* Beside the Nama, in the room the note under the Kode already takes: a line of
                  its own pushed Penagihan out of a window of 1366 × 650 (#667). */}
                {record !== undefined && (
                  <CheckboxField
                    control={shared}
                    idPrefix={idPrefix}
                    name="is_active"
                    heading={page.text.statusLabel}
                    label={page.text.activeLabel}
                  />
                )}
              </Flex>
              <Identity form={form} record={start} />
              {/* What the last isian keeps under it stands above the rule, and a card's own room
                under it, as between two cards of Pengaturan. */}
              <Divider style={{ marginBlock: `0 ${String(token.margin)}px` }} />
              <h2 className={own.heading}>{text.billing}</h2>
              <Billing form={form} record={start} />
            </Card>
          </CardColumns>
        </ConfigProvider>
        <FormBar
          errorCount={Object.keys(formState.errors).length}
          submitCount={formState.submitCount}
          hints={
            <Typography.Text type="secondary">
              {formState.isDirty ? text.changed : text.unchanged}
            </Typography.Text>
          }
          total={null}
        >
          <Link {...page.list(listSearch)}>{page.text.cancel}</Link>
          <Button
            type={formState.isDirty ? 'primary' : 'default'}
            htmlType="submit"
            loading={saving.isPending}
          >
            {page.text.submit}
          </Button>
        </FormBar>
      </Form>
    </Page>
  );
}

/** Who made the record and who last changed it, and when. */
function History({ record }: { record: TrackedRecord }) {
  const changed = record.updated_at !== record.created_at;
  const steps = [
    ...(changed
      ? [
          {
            Icon: PencilSimpleIcon,
            label: text.updated,
            by: record.updated_by.name,
            at: record.updated_at,
          },
        ]
      : []),
    { Icon: PlusIcon, label: text.created, by: record.created_by.name, at: record.created_at },
  ];
  return (
    <Card>
      <h2 className={own.heading}>{text.history}</h2>
      <TrailSteps steps={steps} />
    </Card>
  );
}
