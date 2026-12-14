import { Link, getRouteApi, useNavigate } from '@tanstack/react-router';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Flex,
  Popconfirm,
  Spin,
  Table,
  theme,
  type TableColumnsType,
} from 'antd';
import { useState } from 'react';

import { ButtonLink } from '../components/ButtonLink';
import { Forbidden } from '../components/Forbidden';
import { Unavailable } from '../components/Unavailable';
import { VoidDialog } from '../components/VoidDialog';
import { TransitionErrors } from '../components/TransitionErrors';
import { DocumentStatusTag } from '../components/DocumentStatusTag';
import { JournalEntrySection } from '../components/JournalEntrySection';
import { RequirePermission } from '../components/RequirePermission';
import { useMe } from '../hooks/useAuth';
import {
  useDeleteManualJournal,
  useManualJournal,
  usePostManualJournal,
  useReturnManualJournalToDraft,
  useSubmitManualJournal,
  useVoidManualJournal,
} from '../hooks/useManualJournals';
import type { Me, ManualJournal, ManualJournalLine } from '../lib/api/client';
import { NotFoundError, PermissionDeniedError, VersionConflictError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';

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
  const voidJournal = useVoidManualJournal();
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
        conflictMessage={text.conflict}
        lineError={text.lineError}
      />
      <TransitionErrors
        error={post.error}
        rejectedMessage={text.postRejected}
        failedMessage={text.postFailed}
        conflictMessage={text.conflict}
        lineError={text.lineError}
      />
      <TransitionErrors
        error={returnToDraft.error}
        rejectedMessage={text.returnRejected}
        failedMessage={text.returnFailed}
        conflictMessage={text.conflict}
        lineError={text.lineError}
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
          title={text.voidTitle(journal.number ?? journal.draft_code)}
          help={text.voidHelp}
          confirmLabel={text.confirmVoid}
          conflictMessage={text.conflict}
          failedMessage={text.voidFailed}
          onVoid={(values) =>
            voidJournal.mutateAsync({ id: journal.id, version: journal.version, ...values })
          }
          pending={voidJournal.isPending}
          error={voidJournal.error}
          onClose={() => {
            voidJournal.reset();
            setVoiding(false);
          }}
        />
      )}
    </Card>
  );
}
