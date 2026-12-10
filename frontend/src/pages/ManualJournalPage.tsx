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

import { ButtonLink } from '../components/ButtonLink';
import { Forbidden } from '../components/Forbidden';
import { ManualJournalStatusTag } from '../components/ManualJournalStatusTag';
import { RequirePermission } from '../components/RequirePermission';
import { useMe } from '../hooks/useAuth';
import { useDeleteManualJournal, useManualJournal } from '../hooks/useManualJournals';
import type { ManualJournal, ManualJournalLine } from '../lib/api/client';
import { NotFoundError, PermissionDeniedError, VersionConflictError } from '../lib/api/errors';
import { formatDate } from '../lib/fiscalPeriods';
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
      <JournalMissing
        message={query.error instanceof NotFoundError ? text.notFound : text.loadFailed}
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
  const editable = query.data.status === 'DRAFT' && can(me.data, 'manual_journal.create');
  return <JournalDetail journal={query.data} editable={editable} />;
}

/** Why a journal cannot be shown, with the way back to the list. */
export function JournalMissing({ message }: { message: string }) {
  const { token } = theme.useToken();
  return (
    <Flex vertical gap={token.marginMD}>
      <Alert type="error" showIcon title={message} />
      <Link to="/finance/manual-journals">{text.backToList}</Link>
    </Flex>
  );
}

/** A line with its 1-based place in the journal, which is also its row key. */
type NumberedLine = ManualJournalLine & { no: number };

function lineColumns(journal: ManualJournal): TableColumnsType<NumberedLine> {
  const amountOn = (line: NumberedLine, side: ManualJournalLine['side']) =>
    line.side === side ? formatAmount(line.amount, journal.currency.minor_unit) : '';
  return [
    { title: text.lineNumberLabel, dataIndex: 'no', key: 'no' },
    {
      title: text.accountLabel,
      key: 'account',
      render: (_, { account }) => text.accountOption(account.code, account.name),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) =>
        cost_center === undefined ? '' : text.accountOption(cost_center.code, cost_center.name),
    },
    { title: text.memoLabel, dataIndex: 'memo', key: 'memo' },
    {
      title: text.debit,
      key: 'debit',
      align: 'right',
      render: (_, line) => amountOn(line, 'DEBIT'),
    },
    {
      title: text.credit,
      key: 'credit',
      align: 'right',
      render: (_, line) => amountOn(line, 'CREDIT'),
    },
  ];
}

interface JournalDetailProps {
  journal: ManualJournal;
  editable: boolean;
}

function JournalDetail({ journal, editable }: JournalDetailProps) {
  const { token } = theme.useToken();
  const navigate = useNavigate();
  const remove = useDeleteManualJournal();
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
          {editable && (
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
      <Descriptions column={2} style={{ marginBottom: token.marginLG }}>
        <Descriptions.Item label={text.codeLabel}>{journal.draft_code}</Descriptions.Item>
        {journal.number !== undefined && (
          <Descriptions.Item label={text.numberLabel}>{journal.number}</Descriptions.Item>
        )}
        <Descriptions.Item label={text.statusLabel}>
          <ManualJournalStatusTag status={journal.status} />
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
    </Card>
  );
}
