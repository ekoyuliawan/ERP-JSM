import { Link, getRouteApi } from '@tanstack/react-router';
import {
  Alert,
  Card,
  Flex,
  Form,
  Input,
  Select,
  Spin,
  Table,
  theme,
  type TableColumnsType,
} from 'antd';

import { ButtonLink } from '../components/ButtonLink';
import { Forbidden } from '../components/Forbidden';
import { DocumentStatusTag } from '../components/DocumentStatusTag';
import { RequirePermission } from '../components/RequirePermission';
import { useMe } from '../hooks/useAuth';
import { useManualJournals } from '../hooks/useManualJournals';
import type { ManualJournalSummary } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import {
  type ManualJournalSearch,
  manualJournalPageSize,
  manualJournalSearchSchema,
  manualJournalStatuses,
} from '../lib/manualJournalSearch';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';
import { cycleText, manualJournals } from '../lib/sourceDocuments';

const text = messages.manualJournals;
const cycle = cycleText(manualJournals);
const route = getRouteApi('/shell/finance/manual-journals');

export function ManualJournalsPage() {
  return (
    <RequirePermission permission="manual_journal.read">
      <ManualJournalsContent />
    </RequirePermission>
  );
}

const statusOptions: { value: ManualJournalSearch['status']; label: string }[] = [
  { value: 'all', label: text.allStatuses },
  ...manualJournalStatuses.map((status) => ({
    value: status,
    label: messages.documentStatus[status],
  })),
];

const columns: TableColumnsType<ManualJournalSummary> = [
  {
    title: cycle.codeLabel,
    key: 'code',
    render: (_, journal) => (
      <Link to="/finance/manual-journals/$manualJournalId" params={{ manualJournalId: journal.id }}>
        {journal.number ?? journal.draft_code}
      </Link>
    ),
  },
  {
    title: text.dateLabel,
    key: 'date',
    render: (_, journal) => formatDate(journal.journal_date),
  },
  { title: text.descriptionLabel, dataIndex: 'description', key: 'description' },
  {
    title: cycle.statusLabel,
    key: 'status',
    render: (_, journal) => <DocumentStatusTag status={journal.status} />,
  },
  {
    title: text.totalDebitLabel,
    key: 'debit',
    align: 'right',
    render: (_, journal) => formatAmount(journal.total_debit, journal.currency.minor_unit),
  },
  {
    title: text.totalCreditLabel,
    key: 'credit',
    align: 'right',
    render: (_, journal) => formatAmount(journal.total_credit, journal.currency.minor_unit),
  },
];

function ManualJournalsContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  // ISO dates compare correctly as text.
  const rangeValid =
    search.date_from === '' || search.date_to === '' || search.date_from <= search.date_to;
  const query = useManualJournals(search, rangeValid);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (me.data === undefined) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }

  const filtered = search.status !== 'all' || search.date_from !== '' || search.date_to !== '';
  const setDate = (bound: 'date_from' | 'date_to', value: string) => {
    void navigate({ search: (prev) => ({ ...prev, [bound]: value, page: 1 }) });
  };

  return (
    <Card
      title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>}
      extra={
        can(me.data, 'manual_journal.create') && (
          <ButtonLink type="primary" to="/finance/manual-journals/new">
            {text.create}
          </ButtonLink>
        )
      }
    >
      <Form layout="inline" style={{ marginBottom: token.marginMD }}>
        <Form.Item label={cycle.statusLabel} htmlFor="manual-journal-status-filter">
          <Select
            id="manual-journal-status-filter"
            aria-label={cycle.statusLabel}
            style={{ minWidth: 160 }}
            value={search.status}
            options={statusOptions}
            onChange={(value: string) => {
              const status = manualJournalSearchSchema.shape.status.parse(value);
              // A different filter has different pages, so it starts from the first.
              void navigate({ search: (prev) => ({ ...prev, status, page: 1 }) });
            }}
          />
        </Form.Item>
        <Form.Item label={text.dateFromLabel} htmlFor="manual-journal-date-from">
          <Input
            id="manual-journal-date-from"
            type="date"
            value={search.date_from}
            onChange={(event) => {
              setDate('date_from', event.target.value);
            }}
          />
        </Form.Item>
        <Form.Item label={text.dateToLabel} htmlFor="manual-journal-date-to">
          <Input
            id="manual-journal-date-to"
            type="date"
            value={search.date_to}
            onChange={(event) => {
              setDate('date_to', event.target.value);
            }}
          />
        </Form.Item>
      </Form>
      {!rangeValid && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.invalidRange}
        />
      )}
      {query.isError && !(query.error instanceof PermissionDeniedError) && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={cycle.loadFailed}
        />
      )}
      <Table<ManualJournalSummary>
        rowKey="id"
        columns={columns}
        dataSource={rangeValid ? query.data?.items : []}
        loading={query.isFetching}
        locale={{ emptyText: filtered ? text.emptyFiltered : text.empty }}
        pagination={{
          current: search.page,
          pageSize: manualJournalPageSize,
          total: rangeValid ? (query.data?.total ?? 0) : 0,
          showSizeChanger: false,
          showTotal: (total) => text.total(total),
          onChange: (page) => {
            void navigate({ search: (prev) => ({ ...prev, page }) });
          },
        }}
      />
    </Card>
  );
}
