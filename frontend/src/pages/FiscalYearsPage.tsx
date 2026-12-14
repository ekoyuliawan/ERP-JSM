import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Card,
  Empty,
  Flex,
  Form,
  InputNumber,
  Modal,
  Pagination,
  Popconfirm,
  Spin,
  Table,
  Tag,
  Typography,
  theme,
  type TableColumnsType,
} from 'antd';
import { Link, getRouteApi } from '@tanstack/react-router';
import { type CSSProperties, type ReactNode, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { AccountMappingsLink } from '../components/AccountMappingsLink';
import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { SaveErrors } from '../components/SaveErrors';
import { useMe } from '../hooks/useAuth';
import {
  type FiscalPeriodChange,
  type FiscalPeriodTransition,
  useCreateFiscalYear,
  useFiscalYears,
  useTransitionFiscalPeriod,
} from '../hooks/useFiscalYears';
import type { FiscalPeriod, FiscalYear, PendingDocument } from '../lib/api/client';
import {
  AccountMappingMissingError,
  FiscalPeriodHasPendingDocumentsError,
  FiscalPeriodOutOfOrderError,
  PermissionDeniedError,
  VersionConflictError,
} from '../lib/api/errors';
import {
  type NewFiscalYearValues,
  formatDateRange,
  newFiscalYearSchema,
  periodName,
} from '../lib/fiscalPeriods';
import { fiscalYearPageSize } from '../lib/fiscalYearSearch';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { placeServerErrors } from '../lib/serverErrors';

const text = messages.fiscalPeriods;
const route = getRouteApi('/shell/finance/fiscal-years');
const dateTimeFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short' });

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

  const years = query.data.items;
  const canUpdate = can(me.data, 'fiscal_period.update');
  // The server knows these across every page; this page may hold neither.
  const changeable: ChangeablePeriods = {
    close: query.data.closable_period_id,
    reopen: query.data.reopenable_period_id,
  };
  const change = (kind: FiscalPeriodChange, period: FiscalPeriod) => {
    setNotice(null);
    transition.mutate(
      { change: kind, period },
      {
        onSuccess: () => {
          setNotice(changeText[kind].done(periodName(period)));
        },
      },
    );
  };
  const alertStyle = { marginBottom: token.marginMD };

  return (
    <Card
      title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>}
      extra={
        can(me.data, 'fiscal_period.create') && (
          <Button
            type="primary"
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
      {notice !== null && <Alert type="success" showIcon style={alertStyle} title={notice} />}
      {transition.isError && (
        <TransitionFailure
          error={transition.error}
          transition={transition.variables}
          style={alertStyle}
        />
      )}
      {years.length === 0 ? (
        <Empty description={text.empty} />
      ) : (
        years.map((year) => (
          <FiscalYearSection
            key={year.id}
            year={year}
            canUpdate={canUpdate}
            changeable={changeable}
            busy={transition.isPending}
            onChange={change}
          />
        ))
      )}
      <Flex justify="end">
        <Pagination
          current={search.page}
          pageSize={fiscalYearPageSize}
          total={query.data.total}
          showSizeChanger={false}
          showTotal={(total) => text.total(total)}
          onChange={(page) => {
            void navigate({ search: (prev) => ({ ...prev, page }) });
          }}
        />
      </Flex>
      {creating && (
        <FiscalYearCreator
          // The first Fiscal Year may start in any year; this one is a sensible start.
          startYear={query.data.next_start_year ?? new Date().getFullYear()}
          onClose={() => {
            setCreating(false);
          }}
          onCreated={(created) => {
            setCreating(false);
            setNotice(text.created(created.name));
          }}
        />
      )}
    </Card>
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
      text.closePending(periodName(period), pendingSummary(error.documents)),
      <PendingDocumentLinks period={period} documents={error.documents} />,
    );
  }
  if (error instanceof AccountMappingMissingError) {
    return rejection(text.closeRetainedEarningsUnmapped, <AccountMappingsLink />);
  }
  if (error instanceof VersionConflictError) {
    return rejection(text.conflict);
  }
  return <Alert type="error" showIcon style={style} title={text.changeFailed} />;
}

/** Counts the documents holding a close back, e.g. "2 Jurnal Umum dan 1 Faktur Penjualan". */
function pendingSummary(documents: PendingDocument[]): string {
  const counts = documents.map(
    ({ document_type, count }) => `${String(count)} ${text.pendingDocumentTypes[document_type]}`,
  );
  const last = counts.pop();
  return counts.length === 0 ? (last ?? '') : `${counts.join(', ')} dan ${last ?? ''}`;
}

/** A link to the list of each kind of document still waiting to be posted in period. */
function PendingDocumentLinks({
  period,
  documents,
}: {
  period: FiscalPeriod;
  documents: PendingDocument[];
}) {
  const { token } = theme.useToken();
  const pending = new Set(documents.map(({ document_type }) => document_type));
  return (
    <Flex gap={token.marginMD}>
      {pending.has('MANUAL_JOURNAL') && <PendingJournalsLink period={period} />}
      {pending.has('SALES_INVOICE') && <PendingInvoicesLink period={period} />}
    </Flex>
  );
}

function PendingInvoicesLink({ period }: { period: FiscalPeriod }) {
  return (
    <Link
      to="/sales/invoices"
      search={{
        page: 1,
        status: 'SUBMITTED',
        invoice_date_from: period.start_date,
        invoice_date_to: period.end_date,
      }}
    >
      {text.pendingInvoicesLink}
    </Link>
  );
}

function PendingJournalsLink({ period }: { period: FiscalPeriod }) {
  return (
    <Link
      to="/finance/manual-journals"
      search={{
        page: 1,
        status: 'SUBMITTED',
        date_from: period.start_date,
        date_to: period.end_date,
      }}
    >
      {text.pendingJournalsLink}
    </Link>
  );
}

interface FiscalYearSectionProps {
  year: FiscalYear;
  canUpdate: boolean;
  changeable: ChangeablePeriods;
  busy: boolean;
  onChange: (kind: FiscalPeriodChange, period: FiscalPeriod) => void;
}

function FiscalYearSection({
  year,
  canUpdate,
  changeable,
  busy,
  onChange,
}: FiscalYearSectionProps) {
  const { token } = theme.useToken();
  const columns: TableColumnsType<FiscalPeriod> = [
    { title: text.periodLabel, key: 'period', render: (_, period) => periodName(period) },
    {
      title: text.datesLabel,
      key: 'dates',
      render: (_, period) => formatDateRange(period),
    },
    {
      title: text.statusLabel,
      key: 'status',
      render: (_, { status }) =>
        status === 'OPEN' ? <Tag color="success">{text.open}</Tag> : <Tag>{text.closed}</Tag>,
    },
    {
      title: text.historyLabel,
      key: 'history',
      render: (_, period) => <History period={period} />,
    },
  ];
  if (canUpdate) {
    columns.push({
      title: text.actionsLabel,
      key: 'actions',
      render: (_, period) => {
        const kind = changes.find((k) => changeable[k] === period.id);
        if (kind === undefined) {
          return null;
        }
        const copy = changeText[kind];
        return (
          <Popconfirm
            title={copy.confirm(periodName(period))}
            description={copy.confirmHelp}
            okText={copy.confirmOk}
            cancelText={text.cancel}
            onConfirm={() => {
              onChange(kind, period);
            }}
          >
            <Button size="small" disabled={busy}>
              {copy.action}
            </Button>
          </Popconfirm>
        );
      },
    });
  }
  return (
    <section style={{ marginBottom: token.marginLG }}>
      <Flex align="baseline" gap={token.marginSM}>
        <Typography.Title level={2} style={{ fontSize: token.fontSizeHeading5 }}>
          {year.name}
        </Typography.Title>
        <Typography.Text type="secondary">{formatDateRange(year)}</Typography.Text>
        {year.closing_entry_numbers.length > 0 && (
          <Typography.Text type="secondary">
            {text.closingEntries(year.closing_entry_numbers)}
          </Typography.Text>
        )}
      </Flex>
      <Table<FiscalPeriod>
        rowKey="id"
        size="small"
        columns={columns}
        dataSource={year.periods}
        pagination={false}
      />
    </section>
  );
}

/** Who last closed and reopened the period, and when; empty while it has never changed. */
function History({ period }: { period: FiscalPeriod }) {
  const lines: string[] = [];
  if (period.closed_at !== undefined && period.closed_by !== undefined) {
    lines.push(
      text.closedBy(dateTimeFormat.format(new Date(period.closed_at)), period.closed_by.email),
    );
  }
  if (period.reopened_at !== undefined && period.reopened_by !== undefined) {
    lines.push(
      text.reopenedBy(
        dateTimeFormat.format(new Date(period.reopened_at)),
        period.reopened_by.email,
      ),
    );
  }
  return (
    <Flex vertical>
      {lines.map((line) => (
        <Typography.Text key={line} type="secondary">
          {line}
        </Typography.Text>
      ))}
    </Flex>
  );
}

interface FiscalYearCreatorProps {
  startYear: number;
  onClose: () => void;
  onCreated: (year: FiscalYear) => void;
}

const newFiscalYearFields = ['start_year'] as const;

function FiscalYearCreator({ startYear, onClose, onCreated }: FiscalYearCreatorProps) {
  const { token } = theme.useToken();
  const create = useCreateFiscalYear();
  const { control, handleSubmit, setError } = useForm<NewFiscalYearValues>({
    resolver: zodResolver(newFiscalYearSchema),
    mode: 'onTouched',
    defaultValues: { start_year: startYear },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      onCreated(await create.mutateAsync(values));
    } catch (error) {
      placeServerErrors(error, newFiscalYearFields, setError);
    }
  });

  const id = 'fiscal-year-start-year';
  const helpId = `${id}-help`;
  return (
    <Modal open title={text.createTitle} onCancel={onClose} footer={null} destroyOnHidden>
      <SaveErrors
        error={create.error}
        fields={newFiscalYearFields}
        conflictMessage={text.createFailed}
        failedMessage={text.createFailed}
      />
      <Form
        layout="vertical"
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
                extra={text.startYearHelp}
                validateStatus={help === undefined ? '' : 'error'}
                help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
              >
                <InputNumber
                  id={id}
                  // An emptied input is held as NaN, so the schema rejects it, but shows empty.
                  value={Number.isNaN(field.value) ? null : field.value}
                  onChange={(value) => {
                    field.onChange(value ?? Number.NaN);
                  }}
                  onBlur={field.onBlur}
                  precision={0}
                  controls={false}
                  aria-invalid={help !== undefined}
                  aria-describedby={help === undefined ? undefined : helpId}
                />
              </Form.Item>
            );
          }}
        />
        <Flex justify="end" gap={token.marginSM}>
          <Button onClick={onClose}>{text.cancel}</Button>
          <Button type="primary" htmlType="submit" loading={create.isPending}>
            {text.submit}
          </Button>
        </Flex>
      </Form>
    </Modal>
  );
}
