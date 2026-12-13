import { zodResolver } from '@hookform/resolvers/zod';
import { Link, getRouteApi, useNavigate } from '@tanstack/react-router';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Flex,
  Form,
  Input,
  Modal,
  Popconfirm,
  Spin,
  Table,
  theme,
  type TableColumnsType,
} from 'antd';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { ButtonLink } from '../components/ButtonLink';
import { Forbidden } from '../components/Forbidden';
import { Unavailable } from '../components/Unavailable';
import { DocumentStatusTag } from '../components/DocumentStatusTag';
import { RequirePermission } from '../components/RequirePermission';
import { SaveErrors } from '../components/SaveErrors';
import { useMe } from '../hooks/useAuth';
import {
  useDeleteManualJournal,
  useManualJournal,
  usePostManualJournal,
  useReturnManualJournalToDraft,
  useSubmitManualJournal,
  useVoidManualJournal,
} from '../hooks/useManualJournals';
import type {
  JournalEntry,
  JournalEntryLine,
  Me,
  ManualJournal,
  ManualJournalLine,
} from '../lib/api/client';
import {
  NotFoundError,
  PermissionDeniedError,
  ServerValidationError,
  VersionConflictError,
} from '../lib/api/errors';
import { formatDate, today } from '../lib/dates';
import { lineOfField } from '../lib/manualJournalForm';
import { type VoidValues, voidFields, voidSchema } from '../lib/manualJournalVoid';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';
import { placeServerErrors } from '../lib/serverErrors';

const text = messages.manualJournals;
const route = getRouteApi('/shell/finance/manual-journals/$manualJournalId');
const dateTimeFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short' });

export function ManualJournalPage() {
  return (
    <RequirePermission permission="manual_journal.read">
      <ManualJournalContent />
    </RequirePermission>
  );
}

function ManualJournalContent() {
  const { manualJournalId } = route.useParams();
  const query = useManualJournal(manualJournalId);
  const me = useMe();

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (query.isError) {
    return (
      <Unavailable
        message={query.error instanceof NotFoundError ? text.notFound : text.loadFailed}
        back={{ to: '/finance/manual-journals' }}
        backLabel={text.backToList}
      />
    );
  }
  if (query.data === undefined || me.data === undefined) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }
  return <JournalDetail journal={query.data} actions={actionsOn(query.data, me.data)} />;
}

/** What the User may do to the journal in its current status. */
interface JournalActions {
  /** Edit or delete: only a DRAFT, by whoever may create journals. */
  editable: boolean;
  submittable: boolean;
  /** Sent back by its submitter, or by the reviewer who would otherwise post it. */
  returnable: boolean;
  postable: boolean;
  /** Only a POSTED journal is voided, and only once. */
  voidable: boolean;
}

function actionsOn(journal: ManualJournal, me: Me): JournalActions {
  const draft = journal.status === 'DRAFT';
  const submitted = journal.status === 'SUBMITTED';
  return {
    editable: draft && can(me, 'manual_journal.create'),
    submittable: draft && can(me, 'manual_journal.submit'),
    returnable: submitted && (can(me, 'manual_journal.submit') || can(me, 'manual_journal.post')),
    postable: submitted && can(me, 'manual_journal.post'),
    voidable: journal.status === 'POSTED' && can(me, 'manual_journal.void'),
  };
}

/** A line with its 1-based place in the journal, which is also its row key. */
interface NumberedLine extends ManualJournalLine {
  no: number;
}

function lineColumns(journal: ManualJournal): TableColumnsType<NumberedLine> {
  const amountOn = (line: NumberedLine, side: ManualJournalLine['side']) =>
    line.side === side ? formatAmount(line.amount, journal.currency.minor_unit) : '';
  return [
    { title: text.lineNumberLabel, dataIndex: 'no', key: 'no' },
    {
      title: text.accountLabel,
      key: 'account',
      render: (_, { account }) => text.refLabel(account.code, account.name),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) =>
        cost_center === undefined ? '' : text.refLabel(cost_center.code, cost_center.name),
    },
    { title: text.memoLabel, dataIndex: 'memo', key: 'memo' },
    {
      title: text.side.DEBIT,
      key: 'debit',
      align: 'right',
      render: (_, line) => amountOn(line, 'DEBIT'),
    },
    {
      title: text.side.CREDIT,
      key: 'credit',
      align: 'right',
      render: (_, line) => amountOn(line, 'CREDIT'),
    },
  ];
}

/** A Journal Entry line with its 1-based place in the entry, which is also its row key. */
interface NumberedEntryLine extends JournalEntryLine {
  no: number;
}

function entryLineColumns(minorUnit: number): TableColumnsType<NumberedEntryLine> {
  const amountOn = (line: NumberedEntryLine, side: JournalEntryLine['side']) =>
    line.side === side ? formatAmount(line.amount_base, minorUnit) : '';
  return [
    { title: text.lineNumberLabel, dataIndex: 'no', key: 'no' },
    {
      title: text.accountLabel,
      key: 'account',
      render: (_, { account }) => text.refLabel(account.code, account.name),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) =>
        cost_center === undefined ? '' : text.refLabel(cost_center.code, cost_center.name),
    },
    { title: text.memoLabel, dataIndex: 'memo', key: 'memo' },
    {
      title: text.side.DEBIT,
      key: 'debit',
      align: 'right',
      render: (_, line) => amountOn(line, 'DEBIT'),
    },
    {
      title: text.side.CREDIT,
      key: 'credit',
      align: 'right',
      render: (_, line) => amountOn(line, 'CREDIT'),
    },
  ];
}

interface JournalEntrySectionProps {
  /** Ids the section's heading, which names it. */
  id: string;
  title: string;
  help: string;
  entry: JournalEntry;
  /** Decimals of the Base Currency, which every amount_base is in. */
  minorUnit: number;
}

/**
 * A ledger record the Posting Engine wrote for the journal, at posting or at void; final, so
 * only ever shown.
 */
function JournalEntrySection({ id, title, help, entry, minorUnit }: JournalEntrySectionProps) {
  const { token } = theme.useToken();
  return (
    <section aria-labelledby={id} style={{ marginTop: token.marginLG }}>
      <h2 id={id} style={{ fontSize: token.fontSizeHeading5 }}>
        {title}
      </h2>
      <p style={{ color: token.colorTextSecondary }}>{help}</p>
      <Table<NumberedEntryLine>
        rowKey="no"
        columns={entryLineColumns(minorUnit)}
        dataSource={entry.lines.map((line, index) => ({ ...line, no: index + 1 }))}
        pagination={false}
      />
    </section>
  );
}

interface JournalDetailProps {
  journal: ManualJournal;
  actions: JournalActions;
}

function JournalDetail({ journal, actions }: JournalDetailProps) {
  const { token } = theme.useToken();
  const navigate = useNavigate();
  const remove = useDeleteManualJournal();
  const submit = useSubmitManualJournal();
  const returnToDraft = useReturnManualJournalToDraft();
  const post = usePostManualJournal();
  const [voiding, setVoiding] = useState(false);
  const current = { id: journal.id, version: journal.version };
  const minorUnit = journal.currency.minor_unit;
  const title = text.detailTitle(journal.number ?? journal.draft_code);

  const onDelete = async () => {
    try {
      await remove.mutateAsync({ id: journal.id, version: journal.version });
      await navigate({ to: '/finance/manual-journals' });
    } catch {
      // The alert below says why; the journal stays on screen.
    }
  };

  return (
    <Card
      title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{title}</h1>}
      extra={
        <Flex gap={token.marginSM}>
          <Link to="/finance/manual-journals">{text.backToList}</Link>
          {actions.submittable && (
            <Button
              type="primary"
              loading={submit.isPending}
              onClick={() => {
                returnToDraft.reset();
                submit.mutate(current);
              }}
            >
              {text.submit}
            </Button>
          )}
          {actions.postable && (
            <Button
              type="primary"
              loading={post.isPending}
              onClick={() => {
                returnToDraft.reset();
                post.mutate(current);
              }}
            >
              {text.post}
            </Button>
          )}
          {actions.voidable && (
            <Button
              danger
              onClick={() => {
                setVoiding(true);
              }}
            >
              {text.void}
            </Button>
          )}
          {actions.returnable && (
            <Button
              loading={returnToDraft.isPending}
              onClick={() => {
                submit.reset();
                post.reset();
                returnToDraft.mutate(current);
              }}
            >
              {text.returnToDraft}
            </Button>
          )}
          {actions.editable && (
            <>
              <ButtonLink
                to="/finance/manual-journals/$manualJournalId/edit"
                params={{ manualJournalId: journal.id }}
              >
                {text.edit}
              </ButtonLink>
              <Popconfirm
                title={text.deleteConfirm(journal.draft_code)}
                description={text.deleteHelp}
                okText={text.confirmDelete}
                cancelText={text.cancel}
                okButtonProps={{ danger: true, loading: remove.isPending }}
                onConfirm={() => void onDelete()}
              >
                <Button danger>{text.delete}</Button>
              </Popconfirm>
            </>
          )}
        </Flex>
      }
    >
      {remove.error !== null && (
        <Alert
          type={remove.error instanceof VersionConflictError ? 'warning' : 'error'}
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={remove.error instanceof VersionConflictError ? text.conflict : text.deleteFailed}
        />
      )}
      <TransitionErrors
        error={submit.error}
        rejectedMessage={text.submitRejected}
        failedMessage={text.submitFailed}
      />
      <TransitionErrors
        error={post.error}
        rejectedMessage={text.postRejected}
        failedMessage={text.postFailed}
      />
      <TransitionErrors
        error={returnToDraft.error}
        rejectedMessage={text.returnRejected}
        failedMessage={text.returnFailed}
      />
      <Descriptions column={2} style={{ marginBottom: token.marginLG }}>
        <Descriptions.Item label={text.codeLabel}>{journal.draft_code}</Descriptions.Item>
        {journal.number !== undefined && (
          <Descriptions.Item label={text.numberLabel}>{journal.number}</Descriptions.Item>
        )}
        <Descriptions.Item label={text.statusLabel}>
          <DocumentStatusTag status={journal.status} labels={text.status} />
        </Descriptions.Item>
        <Descriptions.Item label={text.dateLabel}>
          {formatDate(journal.journal_date)}
        </Descriptions.Item>
        <Descriptions.Item label={text.currencyLabel}>
          {text.currencyValue(journal.currency.code, journal.exchange_rate)}
        </Descriptions.Item>
        <Descriptions.Item label={text.descriptionLabel}>{journal.description}</Descriptions.Item>
        {journal.external_reference !== undefined && (
          <Descriptions.Item label={text.referenceLabel}>
            {journal.external_reference}
          </Descriptions.Item>
        )}
        <Descriptions.Item label={text.createdLabel}>
          {text.byAt(dateTimeFormat.format(new Date(journal.created_at)), journal.created_by.email)}
        </Descriptions.Item>
        <Descriptions.Item label={text.updatedLabel}>
          {text.byAt(dateTimeFormat.format(new Date(journal.updated_at)), journal.updated_by.email)}
        </Descriptions.Item>
        {journal.submitted_at !== undefined && journal.submitted_by !== undefined && (
          <Descriptions.Item label={text.submittedLabel}>
            {text.byAt(
              dateTimeFormat.format(new Date(journal.submitted_at)),
              journal.submitted_by.email,
            )}
          </Descriptions.Item>
        )}
        {journal.posted_at !== undefined && journal.posted_by !== undefined && (
          <Descriptions.Item label={text.postedLabel}>
            {text.byAt(dateTimeFormat.format(new Date(journal.posted_at)), journal.posted_by.email)}
          </Descriptions.Item>
        )}
        {journal.voided_at !== undefined && journal.voided_by !== undefined && (
          <Descriptions.Item label={text.voidedLabel}>
            {text.byAt(dateTimeFormat.format(new Date(journal.voided_at)), journal.voided_by.email)}
          </Descriptions.Item>
        )}
        {journal.void_date !== undefined && (
          <Descriptions.Item label={text.voidDateLabel}>
            {formatDate(journal.void_date)}
          </Descriptions.Item>
        )}
        {journal.void_reason !== undefined && (
          <Descriptions.Item label={text.voidReasonShownLabel}>
            {journal.void_reason}
          </Descriptions.Item>
        )}
      </Descriptions>
      <Table<NumberedLine>
        rowKey="no"
        columns={lineColumns(journal)}
        dataSource={journal.lines.map((line, index) => ({ ...line, no: index + 1 }))}
        pagination={false}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0} colSpan={4}>
              {text.totalDebitLabel} / {text.totalCreditLabel}
            </Table.Summary.Cell>
            <Table.Summary.Cell index={4} align="right">
              {formatAmount(journal.total_debit, minorUnit)}
            </Table.Summary.Cell>
            <Table.Summary.Cell index={5} align="right">
              {formatAmount(journal.total_credit, minorUnit)}
            </Table.Summary.Cell>
          </Table.Summary.Row>
        )}
      />
      {journal.journal_entry !== undefined && (
        <JournalEntrySection
          id="journal-entry-title"
          title={text.journalEntryTitle}
          help={text.journalEntryHelp}
          entry={journal.journal_entry}
          minorUnit={minorUnit}
        />
      )}
      {journal.reversal_journal_entry !== undefined && (
        <JournalEntrySection
          id="reversal-entry-title"
          title={text.reversalTitle}
          help={text.reversalHelp(formatDate(journal.reversal_journal_entry.entry_date))}
          entry={journal.reversal_journal_entry}
          minorUnit={minorUnit}
        />
      )}
      {voiding && (
        <VoidDialog
          journal={journal}
          onClose={() => {
            setVoiding(false);
          }}
        />
      )}
    </Card>
  );
}

interface VoidDialogProps {
  journal: ManualJournal;
  onClose: () => void;
}

/** Asks for the void date (today unless changed) and the reason, then voids the journal. */
function VoidDialog({ journal, onClose }: VoidDialogProps) {
  const { token } = theme.useToken();
  const voidJournal = useVoidManualJournal();
  const { control, handleSubmit, setError } = useForm<VoidValues>({
    resolver: zodResolver(voidSchema),
    mode: 'onTouched',
    defaultValues: { void_date: today(), reason: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await voidJournal.mutateAsync({ id: journal.id, version: journal.version, ...values });
      onClose();
    } catch (error) {
      placeServerErrors(error, voidFields, setError);
    }
  });

  const title = text.voidTitle(journal.number ?? journal.draft_code);
  return (
    <Modal open title={title} onCancel={onClose} footer={null} destroyOnHidden>
      <p style={{ color: token.colorTextSecondary }}>{text.voidHelp}</p>
      <SaveErrors
        error={voidJournal.error}
        fields={voidFields}
        conflictMessage={text.conflict}
        failedMessage={text.voidFailed}
      />
      <Form layout="vertical" aria-label={title} onFinish={() => void onSubmit()} noValidate>
        <Controller
          name="void_date"
          control={control}
          render={({ field, fieldState }) => {
            const id = 'void-date';
            const help = fieldState.error?.message;
            return (
              <Form.Item
                label={text.voidDateLabel}
                htmlFor={id}
                validateStatus={help === undefined ? '' : 'error'}
                help={help === undefined ? undefined : <span id={`${id}-help`}>{help}</span>}
              >
                <Input
                  id={id}
                  type="date"
                  {...field}
                  aria-invalid={help !== undefined}
                  aria-describedby={help === undefined ? undefined : `${id}-help`}
                />
              </Form.Item>
            );
          }}
        />
        <Controller
          name="reason"
          control={control}
          render={({ field, fieldState }) => {
            const id = 'void-reason';
            const help = fieldState.error?.message;
            return (
              <Form.Item
                label={text.voidReasonLabel}
                htmlFor={id}
                validateStatus={help === undefined ? '' : 'error'}
                help={help === undefined ? undefined : <span id={`${id}-help`}>{help}</span>}
              >
                <Input.TextArea
                  id={id}
                  rows={3}
                  {...field}
                  aria-invalid={help !== undefined}
                  aria-describedby={help === undefined ? undefined : `${id}-help`}
                />
              </Form.Item>
            );
          }}
        />
        <Flex justify="end" gap={token.marginSM}>
          <Button onClick={onClose}>{text.cancel}</Button>
          <Button type="primary" danger htmlType="submit" loading={voidJournal.isPending}>
            {text.confirmVoid}
          </Button>
        </Flex>
      </Form>
    </Modal>
  );
}

interface TransitionErrorsProps {
  error: Error | null;
  /** Titles the list of rules the journal breaks. */
  rejectedMessage: string;
  failedMessage: string;
}

/**
 * Why a status change failed. A journal the Posting Engine rejects lists every rule it breaks,
 * each with the line it is on.
 */
function TransitionErrors({ error, rejectedMessage, failedMessage }: TransitionErrorsProps) {
  const { token } = theme.useToken();
  const style = { marginBottom: token.marginMD };
  if (error === null) {
    return null;
  }
  if (error instanceof VersionConflictError) {
    return <Alert type="warning" showIcon style={style} title={text.conflict} />;
  }
  if (error instanceof ServerValidationError) {
    return (
      <Alert
        type="error"
        showIcon
        style={style}
        title={rejectedMessage}
        description={
          <ul style={{ margin: 0, paddingInlineStart: token.paddingLG }}>
            {error.fields.map(({ field, message }) => {
              const line = lineOfField(field);
              return (
                <li key={field}>{line === undefined ? message : text.lineError(line, message)}</li>
              );
            })}
          </ul>
        }
      />
    );
  }
  return <Alert type="error" showIcon style={style} title={failedMessage} />;
}
