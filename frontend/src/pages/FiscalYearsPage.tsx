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
import { getRouteApi } from '@tanstack/react-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { SaveErrors } from '../components/SaveErrors';
import { useMe } from '../hooks/useAuth';
import {
  type FiscalPeriodChange,
  useCreateFiscalYear,
  useFiscalYears,
  useTransitionFiscalPeriod,
} from '../hooks/useFiscalYears';
import type { FiscalPeriod, FiscalYear } from '../lib/api/client';
import {
  FiscalPeriodOutOfOrderError,
  PermissionDeniedError,
  VersionConflictError,
} from '../lib/api/errors';
import {
  type NewFiscalYearValues,
  changeablePeriods,
  formatDate,
  newFiscalYearSchema,
  nextStartYear,
  periodName,
} from '../lib/fiscalPeriods';
import { fiscalYearPageSize } from '../lib/fiscalYearSearch';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { placeServerErrors } from '../lib/serverErrors';

const text = messages.fiscalPeriods;
const route = getRouteApi('/shell/finance/fiscal-years');
const dateTimeFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short' });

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
  const changeable = changeablePeriods(years);
  const change = (kind: FiscalPeriodChange, period: FiscalPeriod) => {
    setNotice(null);
    transition.mutate(
      { change: kind, period },
      {
        onSuccess: () => {
          const name = periodName(period);
          setNotice(kind === 'close' ? text.closedDone(name) : text.reopenedDone(name));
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
        <Alert
          type={isRejection(transition.error) ? 'warning' : 'error'}
          showIcon
          style={alertStyle}
          title={transitionFailure(transition.error, transition.variables.change)}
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
            toClose={changeable.toClose}
            toReopen={changeable.toReopen}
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
          // Only the first page holds the newest Fiscal Year, which the next one must follow.
          startYear={nextStartYear(search.page === 1 ? years[0] : undefined)}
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

function isRejection(error: Error): boolean {
  return error instanceof FiscalPeriodOutOfOrderError || error instanceof VersionConflictError;
}

function transitionFailure(error: Error, kind: FiscalPeriodChange): string {
  if (error instanceof FiscalPeriodOutOfOrderError) {
    return kind === 'reopen' ? text.reopenOutOfOrder : text.closeOutOfOrder;
  }
  if (error instanceof VersionConflictError) {
    return text.conflict;
  }
  return text.changeFailed;
}

interface FiscalYearSectionProps {
  year: FiscalYear;
  canUpdate: boolean;
  /** Ids of the one period that may close and the one that may reopen, if any. */
  toClose: string | undefined;
  toReopen: string | undefined;
  busy: boolean;
  onChange: (kind: FiscalPeriodChange, period: FiscalPeriod) => void;
}

function FiscalYearSection({
  year,
  canUpdate,
  toClose,
  toReopen,
  busy,
  onChange,
}: FiscalYearSectionProps) {
  const { token } = theme.useToken();
  const columns: TableColumnsType<FiscalPeriod> = [
    { title: text.periodLabel, key: 'period', render: (_, period) => periodName(period) },
    {
      title: text.datesLabel,
      key: 'dates',
      render: (_, period) => `${formatDate(period.start_date)} – ${formatDate(period.end_date)}`,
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
        if (period.id === toClose) {
          return (
            <Popconfirm
              title={text.closeConfirm(periodName(period))}
              description={text.closeConfirmHelp}
              okText={text.confirmClose}
              cancelText={text.cancel}
              onConfirm={() => {
                onChange('close', period);
              }}
            >
              <Button size="small" disabled={busy}>
                {text.close}
              </Button>
            </Popconfirm>
          );
        }
        if (period.id === toReopen) {
          return (
            <Popconfirm
              title={text.reopenConfirm(periodName(period))}
              okText={text.confirmReopen}
              cancelText={text.cancel}
              onConfirm={() => {
                onChange('reopen', period);
              }}
            >
              <Button size="small" disabled={busy}>
                {text.reopen}
              </Button>
            </Popconfirm>
          );
        }
        return null;
      },
    });
  }
  return (
    <section style={{ marginBottom: token.marginLG }}>
      <Flex align="baseline" gap={token.marginSM}>
        <Typography.Title level={2} style={{ fontSize: token.fontSizeHeading5 }}>
          {year.name}
        </Typography.Title>
        <Typography.Text type="secondary">
          {`${formatDate(year.start_date)} – ${formatDate(year.end_date)}`}
        </Typography.Text>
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
