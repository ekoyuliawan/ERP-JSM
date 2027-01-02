import { zodResolver } from '@hookform/resolvers/zod';
import { LockSimpleIcon } from '@phosphor-icons/react/dist/csr/LockSimple';
import { LockSimpleOpenIcon } from '@phosphor-icons/react/dist/csr/LockSimpleOpen';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { TrayIcon } from '@phosphor-icons/react/dist/csr/Tray';
import {
  Alert,
  Button,
  Flex,
  Form,
  InputNumber,
  Table,
  Typography,
  theme,
  type TableColumnsType,
} from 'antd';
import { Link, getRouteApi, linkOptions } from '@tanstack/react-router';
import { type CSSProperties, type ReactNode, useId, useState } from 'react';
import { useForm } from 'react-hook-form';

import { AccountMappingsLink } from '../components/AccountMappingsLink';
import { CenteredNotice } from '../components/CenteredNotice';
import { ConfirmButton } from '../components/ConfirmButton';
import { FailureMessage } from '../components/FailureMessage';
import { FocusableText } from '../components/FocusableText';
import { Forbidden } from '../components/Forbidden';
import { FormDialog } from '../components/FormDialog';
import { ListFoot } from '../components/ListFoot';
import { ContentOutline } from '../components/LoadOutline';
import { LoadedContent } from '../components/LoadedContent';
import { ListNotices } from '../components/MasterList';
import { requiredMark } from '../components/RequiredMark';
import { Page } from '../components/Page';
import { PartHead } from '../components/PartHead';
import { PastEndNotice } from '../components/PastEndNotice';
import {
  actionsColumnClass,
  keptOnSheetClass,
  pageTableLook,
  rowActionClass,
  wholeClass,
} from '../components/pageTable';
import { ReportName } from '../components/ReportTable';
import { ReportSheet, growClass } from '../components/ReportSheet';
import { RequirePermission } from '../components/RequirePermission';
import { refusalAlert } from '../components/RefusalAlert';
import { SaveErrors } from '../components/SaveErrors';
import { StatusLabel } from '../components/StatusLabel';
import { SuccessMessage } from '../components/SuccessMessage';
import { useActionFocus } from '../hooks/useActionFocus';
import { useMe } from '../hooks/useAuth';
import {
  type FiscalPeriodChange,
  type FiscalPeriodTransition,
  useCloseWarnings,
  useCreateFiscalYear,
  useFiscalYears,
  useTransitionFiscalPeriod,
} from '../hooks/useFiscalYears';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type {
  FiscalPeriod,
  FiscalPeriodCloseWarning,
  FiscalYear,
  PendingDocument,
} from '../lib/api/client';
import {
  AccountMappingMissingError,
  FiscalPeriodHasPendingDocumentsError,
  FiscalPeriodOutOfOrderError,
  PermissionDeniedError,
} from '../lib/api/errors';
import { formatDate, formatDateTime } from '../lib/dates';
import {
  type NewFiscalYearValues,
  formatDateRange,
  inOrderOfWork,
  newFiscalYearSchema,
  periodName,
} from '../lib/fiscalPeriods';
import { fiscalYearPageSize } from '../lib/fiscalYearSearch';
import { Controller } from '../lib/formController';
import { unreversedBefore } from '../lib/manualJournalSearch';
import { messages } from '../lib/messages';
import {
  type Destination,
  type SourceDocumentAdapter,
  documentPermission,
  manualJournals,
  sourceDocuments,
} from '../lib/sourceDocuments';
import { can } from '../lib/permissions';
import { placeServerErrors } from '../lib/serverErrors';

const text = messages.fiscalPeriods;
const route = getRouteApi('/shell/finance/fiscal-years');

/** What each change says, from its button to its outcome. */
const changeText = {
  close: {
    action: text.close,
    confirm: text.closeConfirm,
    confirmHelp: text.closeConfirmHelp,
    confirmOk: text.confirmClose,
    done: text.closedDone,
    outOfOrder: text.closeOutOfOrder,
  },
  reopen: {
    action: text.reopen,
    confirm: text.reopenConfirm,
    confirmHelp: undefined,
    confirmOk: text.confirmReopen,
    done: text.reopenedDone,
    outOfOrder: text.reopenOutOfOrder,
  },
} satisfies Record<FiscalPeriodChange, unknown>;

const changes = ['close', 'reopen'] as const satisfies readonly FiscalPeriodChange[];

/** The one period, if any, that each change may apply to. */
type ChangeablePeriods = Record<FiscalPeriodChange, string | undefined>;

export function FiscalYearsPage() {
  return (
    <RequirePermission permission="fiscal_period.read">
      <FiscalYearsContent />
    </RequirePermission>
  );
}

function FiscalYearsContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const query = useFiscalYears(search);
  const transition = useTransitionFiscalPeriod();
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { sentFrom, mayFocus } = useActionFocus();
  // Only the next period to close is ever asked about, and only by whoever may close it.
  useCloseWarnings(
    me.data !== undefined && can(me.data, 'fiscal_period.update')
      ? query.data?.closable_period_id
      : undefined,
  );

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }

  const canUpdate = can(me.data, 'fiscal_period.update');
  const change = async (
    kind: FiscalPeriodChange,
    period: FiscalPeriod,
    button: HTMLElement | null,
  ) => {
    sentFrom(button);
    setNotice(null);
    await transition.mutateAsync({ change: kind, period });
    setNotice(changeText[kind].done(periodName(period)));
  };
  const alertStyle = { marginBottom: token.marginMD };

  return (
    <Page
      fill
      title={text.title}
      actions={
        query.data !== undefined &&
        can(me.data, 'fiscal_period.create') && (
          <Button
            type="primary"
            icon={<PlusIcon aria-hidden />}
            onClick={() => {
              setNotice(null);
              setCreating(true);
            }}
          >
            {text.create}
          </Button>
        )
      }
    >
      <ListNotices>
        {notice !== null && <SuccessMessage message={notice} />}
        <FailureMessage failure={transition.error ?? undefined} mayFocus={mayFocus}>
          {transition.isError && (
            <TransitionFailure
              error={transition.error}
              transition={transition.variables}
              style={alertStyle}
            />
          )}
        </FailureMessage>
      </ListNotices>
      <LoadedContent fill message={text.loadFailed} query={query}>
        {() => {
          const years = query.data;
          if (years === undefined) {
            return <ContentOutline />;
          }
          if (years.items.length === 0 && years.total > 0) {
            return (
              <PastEndNotice
                onLastPage={() => {
                  const page = Math.ceil(years.total / fiscalYearPageSize);
                  void navigate({ search: (prev) => ({ ...prev, page }) });
                }}
              />
            );
          }
          if (years.items.length === 0) {
            return <CenteredNotice Icon={TrayIcon}>{text.empty}</CenteredNotice>;
          }
          // The server knows these across every page; this page may hold neither.
          const changeable: ChangeablePeriods = {
            close: years.closable_period_id,
            reopen: years.reopenable_period_id,
          };
          return (
            <>
              <ReportSheet label={text.title}>
                {inOrderOfWork(years.items).map((year) => (
                  <FiscalYearSection
                    key={year.id}
                    year={year}
                    canUpdate={canUpdate}
                    changeable={changeable}
                    pendingPeriodId={
                      transition.isPending ? transition.variables.period.id : undefined
                    }
                    onChange={change}
                  />
                ))}
              </ReportSheet>
              <ListFoot
                keys={false}
                page={search.page}
                pageSize={fiscalYearPageSize}
                total={years.total}
                totalText={text.total}
                onPage={(page) => {
                  void navigate({ search: (prev) => ({ ...prev, page }) });
                }}
              />
            </>
          );
        }}
      </LoadedContent>
      {creating && query.data !== undefined && (
        <FiscalYearCreator
          // The first Fiscal Year may start in any year; this one is a sensible start.
          startYear={query.data.next_start_year ?? new Date().getFullYear()}
          onClose={() => {
            setCreating(false);
          }}
          onCreated={(created) => {
            setNotice(text.created(created.name));
          }}
        />
      )}
    </Page>
  );
}

/** Why a close or reopen was refused, and where to go about it. */
function TransitionFailure({
  error,
  transition: { change, period },
  style,
}: {
  error: Error;
  transition: FiscalPeriodTransition;
  style: CSSProperties;
}) {
  const rejection = (title: string, action?: ReactNode) => (
    <Alert type="warning" showIcon style={style} title={title} description={action} />
  );
  if (error instanceof FiscalPeriodOutOfOrderError) {
    return rejection(changeText[change].outOfOrder);
  }
  if (error instanceof FiscalPeriodHasPendingDocumentsError) {
    return rejection(
      text.closePending(periodName(period)),
      <PendingDocumentLinks period={period} documents={error.documents} />,
    );
  }
  if (error instanceof AccountMappingMissingError) {
    return rejection(text.closeRetainedEarningsUnmapped, <AccountMappingsLink />);
  }
  return (
    refusalAlert(error, text.conflict, style) ?? (
      <Alert type="error" showIcon style={style} title={text.changeFailed} />
    )
  );
}

/**
 * Each kind of document still waiting to be posted in period, as how many there are: a link to
 * that list for whoever may read it.
 */
function PendingDocumentLinks({
  period,
  documents,
}: {
  period: FiscalPeriod;
  documents: PendingDocument[];
}) {
  const { token } = theme.useToken();
  const me = useMe();
  return (
    <Flex wrap gap={token.marginMD}>
      {documents.map(({ document_type, count }) => {
        const document = sourceDocuments[document_type];
        const words = text.pendingCount(count, document.label);
        // No link to a list the User would be refused; it still counts them.
        return me.data !== undefined && can(me.data, documentPermission(document, 'read')) ? (
          <Link
            key={document_type}
            className={wholeClass}
            {...document.routes.datedBetween('SUBMITTED', period.start_date, period.end_date)}
          >
            {words}
          </Link>
        ) : (
          <span key={document_type} className={wholeClass}>
            {words}
          </span>
        );
      })}
    </Flex>
  );
}

/** One warning as a sentence, and the list that holds what it counts. */
interface WarningLine {
  said: string;
  document: SourceDocumentAdapter;
  list: Destination | undefined;
}

function warningLine(
  period: FiscalPeriod,
  { kind, document_type, count }: FiscalPeriodCloseWarning,
): WarningLine | undefined {
  if (kind === 'UNREVERSED_JOURNALS') {
    return {
      said: text.unreversed(count, formatDate(period.start_date)),
      document: manualJournals,
      list: linkOptions({
        to: '/finance/manual-journals',
        search: { page: 1, status: 'all', ...unreversedBefore(period.start_date) },
      }),
    };
  }
  // Every other kind counts one kind of document.
  if (document_type === undefined) {
    return undefined;
  }
  const document = sourceDocuments[document_type];
  const { datedBetween, awaitingTaxInvoiceBetween } = document.routes;
  const { start_date: from, end_date: to } = period;
  switch (kind) {
    case 'SUBMITTED_DOCUMENTS':
      return {
        said: text.submittedCounted(count, document.label),
        document,
        list: datedBetween('SUBMITTED', from, to),
      };
    case 'DRAFT_DOCUMENTS':
      return {
        said: text.draftCounted(count, document.label),
        document,
        list: datedBetween('DRAFT', from, to),
      };
    case 'MISSING_TAX_INVOICES':
      return {
        said: text.taxInvoiceCounted(count, document.label),
        document,
        list: awaitingTaxInvoiceBetween?.(from, to),
      };
  }
}

/** The warnings of one weight, under the sentence that says what they mean for the close. */
function WarningList({
  type,
  title,
  period,
  warnings,
}: {
  type: 'error' | 'warning';
  title: string;
  period: FiscalPeriod;
  warnings: FiscalPeriodCloseWarning[];
}) {
  const { token } = theme.useToken();
  const me = useMe();
  const titleId = useId();
  if (warnings.length === 0) {
    return null;
  }
  return (
    <Alert
      type={type}
      showIcon
      // One block as compact as the other answers, its icon beside the sentence.
      style={{ marginTop: token.marginSM, alignItems: 'flex-start' }}
      // Down to the middle of the sentence's first line.
      styles={{ icon: { marginTop: token.marginXXS } }}
      title={
        <>
          <span id={titleId}>{title}</span>
          <ul aria-labelledby={titleId} style={{ margin: 0, paddingInlineStart: token.marginMD }}>
            {warnings.map((warning) => {
              const line = warningLine(period, warning);
              if (line === undefined) {
                return null;
              }
              const { said, document, list } = line;
              // No link to a list the User would be refused; the line still counts them.
              const read =
                me.data !== undefined && can(me.data, documentPermission(document, 'read'));
              return (
                <li key={said} style={{ marginTop: token.marginXXS }}>
                  {read && list !== undefined ? <Link {...list}>{said}</Link> : said}
                </li>
              );
            })}
          </ul>
        </>
      }
    />
  );
}

/**
 * What is worth knowing before closing period. It holds nothing back by itself: the answer can be
 * given while it loads, and when it cannot be read.
 */
function CloseWarnings({ period }: { period: FiscalPeriod }) {
  const { token } = theme.useToken();
  const query = useCloseWarnings(period.id);
  // Also while loading again after a failure, so Coba lagi stays on screen.
  const failed = query.isError || (query.errorUpdateCount > 0 && query.data === undefined);
  const warnings = query.data?.warnings ?? [];
  const holding = warnings.filter(({ kind }) => kind === 'SUBMITTED_DOCUMENTS');
  const others = warnings.filter(({ kind }) => kind !== 'SUBMITTED_DOCUMENTS');
  // The short answers stand as high as one another, so the buttons stay put between them.
  const alone = { marginTop: token.marginSM, minHeight: token.controlHeight * 2 };
  return (
    <div role="status">
      {failed ? (
        <Alert
          type="warning"
          showIcon
          style={alone}
          title={text.checkFailed}
          action={
            <Button size="small" loading={query.isFetching} onClick={() => void query.refetch()}>
              {text.retry}
            </Button>
          }
        />
      ) : query.data === undefined ? (
        <Alert type="info" showIcon style={alone} title={text.checking} />
      ) : warnings.length === 0 ? (
        <Alert type="info" showIcon style={alone} title={text.nothingToCheck} />
      ) : (
        <>
          <WarningList type="error" title={text.holdsClose} period={period} warnings={holding} />
          <WarningList type="warning" title={text.checkFirst} period={period} warnings={others} />
        </>
      )}
    </div>
  );
}

interface FiscalYearSectionProps {
  year: FiscalYear;
  canUpdate: boolean;
  changeable: ChangeablePeriods;
  /** The period whose change is being sent, if one is. */
  pendingPeriodId: string | undefined;
  onChange: (
    kind: FiscalPeriodChange,
    period: FiscalPeriod,
    button: HTMLElement | null,
  ) => Promise<void>;
}

const oneLine = () => ({ style: { whiteSpace: 'nowrap' as const } });

function FiscalYearSection({
  year,
  canUpdate,
  changeable,
  pendingPeriodId,
  onChange,
}: FiscalYearSectionProps) {
  const { token } = theme.useToken();
  const columns: TableColumnsType<FiscalPeriod> = [
    // A name and a date range read in pieces where Riwayat takes the room, on paper above all.
    { title: text.periodLabel, key: 'period', onCell: oneLine, render: (_, p) => periodName(p) },
    {
      title: text.datesLabel,
      key: 'dates',
      onCell: oneLine,
      render: (_, period) => formatDateRange(period),
    },
    {
      title: text.statusLabel,
      key: 'status',
      render: (_, { status }) =>
        status === 'OPEN' ? (
          <StatusLabel Icon={LockSimpleOpenIcon} tone="posted">
            {text.open}
          </StatusLabel>
        ) : (
          <StatusLabel Icon={LockSimpleIcon} tone="voided">
            {text.closed}
          </StatusLabel>
        ),
    },
    {
      title: text.historyLabel,
      key: 'history',
      className: growClass,
      render: (_, period) => <History period={period} />,
    },
  ];
  if (canUpdate) {
    columns.push({
      title: text.actionsLabel,
      key: 'actions',
      fixed: 'end',
      className: actionsColumnClass,
      render: (_, period) => {
        // As wide in every year, whatever its buttons say, so they stand in one column.
        const room = { width: token.controlHeight * 3 };
        const kind = changes.find((k) => changeable[k] === period.id);
        if (kind === undefined) {
          return <div style={room} />;
        }
        const copy = changeText[kind];
        return (
          <div style={room}>
            <ConfirmButton
              title={copy.confirm(periodName(period))}
              description={
                kind === 'close' ? (
                  <>
                    {copy.confirmHelp}
                    <CloseWarnings period={period} />
                  </>
                ) : (
                  copy.confirmHelp
                )
              }
              confirmLabel={copy.confirmOk}
              cancelLabel={text.cancel}
              onConfirm={(button) => onChange(kind, period, button)}
              type="link"
              className={rowActionClass}
              // The pressed button stays on, so the focus can go back to it.
              disabled={pendingPeriodId !== undefined && pendingPeriodId !== period.id}
            >
              {copy.action}
            </ConfirmButton>
          </div>
        );
      },
    });
  }
  return (
    <section className={keptOnSheetClass}>
      <PartHead title={year.name}>
        <Typography.Text type="secondary">{formatDateRange(year)}</Typography.Text>
        {year.closing_entry_numbers.length > 0 && (
          <Typography.Text type="secondary">
            {text.closingEntries(year.closing_entry_numbers)}
          </Typography.Text>
        )}
      </PartHead>
      <Table<FiscalPeriod>
        rowKey="id"
        columns={columns}
        dataSource={year.periods}
        pagination={false}
        scroll={{ x: true }}
        {...pageTableLook}
      />
    </section>
  );
}

/** Who last closed and reopened the period, and when; empty while it has never changed. */
function History({ period }: { period: FiscalPeriod }) {
  const lines: string[] = [];
  if (period.closed_at !== undefined && period.closed_by !== undefined) {
    lines.push(text.closedBy(formatDateTime(period.closed_at), period.closed_by.name));
  }
  if (period.reopened_at !== undefined && period.reopened_by !== undefined) {
    lines.push(text.reopenedBy(formatDateTime(period.reopened_at), period.reopened_by.name));
  }
  return lines.length === 0 ? null : (
    <FocusableText>
      <ReportName whole={lines.join(' · ')}>
        {lines.map((line, at) => (
          <Typography.Text key={line} type="secondary">
            {at > 0 && ' · '}
            {line}
          </Typography.Text>
        ))}
      </ReportName>
    </FocusableText>
  );
}

interface FiscalYearCreatorProps {
  startYear: number;
  onClose: () => void;
  /** Called once the server has created the year, before the dialog is closed. */
  onCreated: (year: FiscalYear) => void;
}

const newFiscalYearFields = ['start_year'] as const;

function FiscalYearCreator({ startYear, onClose, onCreated }: FiscalYearCreatorProps) {
  const { token } = theme.useToken();
  const create = useCreateFiscalYear();
  const { control, handleSubmit, setError, formState } = useForm<NewFiscalYearValues>({
    resolver: zodResolver(newFiscalYearSchema),
    mode: 'onTouched',
    defaultValues: { start_year: startYear },
  });
  const unsaved = useUnsavedChanges(formState.isDirty);

  const onSubmit = handleSubmit(async (values) => {
    try {
      onCreated(await create.mutateAsync(values));
      unsaved.saved(onClose);
    } catch (error) {
      placeServerErrors(error, newFiscalYearFields, setError);
    }
  });

  const id = 'fiscal-year-start-year';
  const helpId = `${id}-help`;
  return (
    <FormDialog title={text.createTitle} unsaved={unsaved} onClose={onClose}>
      {(close) => (
        <>
          <SaveErrors
            error={create.error}
            fields={newFiscalYearFields}
            conflictMessage={text.createFailed}
            failedMessage={text.createFailed}
          />
          <Form
            layout="vertical"
            requiredMark={requiredMark}
            aria-label={text.createTitle}
            onFinish={() => void onSubmit()}
            noValidate
          >
            <Controller
              name="start_year"
              control={control}
              render={({ field, fieldState }) => {
                const help = fieldState.error?.message;
                return (
                  <Form.Item
                    label={text.startYearLabel}
                    htmlFor={id}
                    required
                    extra={text.startYearHelp}
                    validateStatus={help === undefined ? '' : 'error'}
                    help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
                  >
                    <InputNumber
                      ref={field.ref}
                      id={id}
                      // An emptied input is held as NaN, so the schema rejects it, but shows empty.
                      value={Number.isNaN(field.value) ? null : field.value}
                      onChange={(value) => {
                        field.onChange(value ?? Number.NaN);
                      }}
                      onBlur={field.onBlur}
                      precision={0}
                      controls={false}
                      aria-required
                      aria-invalid={help !== undefined}
                      aria-describedby={help === undefined ? undefined : helpId}
                    />
                  </Form.Item>
                );
              }}
            />
            <Flex justify="end" gap={token.marginSM}>
              <Button onClick={close}>{text.cancel}</Button>
              <Button type="primary" htmlType="submit" loading={create.isPending}>
                {text.submit}
              </Button>
            </Flex>
          </Form>
        </>
      )}
    </FormDialog>
  );
}
