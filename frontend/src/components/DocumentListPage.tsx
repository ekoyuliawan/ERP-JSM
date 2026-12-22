import { Link } from '@tanstack/react-router';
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
import type { ComponentType } from 'react';

import { useMe } from '../hooks/useAuth';
import { useDocumentList } from '../hooks/useSourceDocument';
import type { DocumentStatus } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import {
  type DateRange,
  type DocumentSearch,
  documentPageSize,
  documentStatusFilters,
  filterChange,
  isFiltered,
  pageChange,
  rangesValid,
} from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { hasOwnData, listRows, loadFailed } from '../lib/queryState';
import { type SourceDocumentAdapter, cycleText, documentPermission } from '../lib/sourceDocuments';
import { ButtonLink } from './ButtonLink';
import { DocumentStatusTag } from './DocumentStatusTag';
import { Forbidden } from './Forbidden';
import { LoadFailed } from './LoadFailed';
import { RequirePermission } from './RequirePermission';

const text = messages.documentForm;

/** What every row of a document's list shows apart from its own columns. */
export interface DocumentSummary {
  id: string;
  draft_code: string;
  number?: string;
  status: DocumentStatus;
}

/** The texts of one document's list, from its own messages. */
export interface DocumentListText {
  title: string;
  empty: string;
  emptyFiltered: string;
  total: (total: number) => string;
  create: string;
}

/** A date range the list filters on, with the labels of its two inputs. */
export interface LabelledRange<Search> extends DateRange<Search> {
  fromLabel: string;
  toLabel: string;
}

export interface DocumentFiltersProps<Search> {
  search: Search;
  onSearch: (change: Partial<Search>) => void;
}

/** What a document declares about its list; the module holds the filters and the table. */
export interface DocumentListDeclaration<
  Summary extends DocumentSummary,
  Search extends DocumentSearch,
> {
  document: SourceDocumentAdapter<unknown>;
  text: DocumentListText;
  /** Makes the filters' ids unique on the page, e.g. "sales-invoice". */
  idPrefix: string;
  fetchList: (search: Search) => Promise<{ items: Summary[]; total: number }>;
  /** Its own columns, between the code and the status. */
  columns: TableColumnsType<Summary>;
  /** Its amounts, after the status. */
  amounts: TableColumnsType<Summary>;
  dateRanges: readonly LabelledRange<Search>[];
  /** Filters of its own, before the status, e.g. Pelanggan. */
  Filters?: ComponentType<DocumentFiltersProps<Search>>;
}

interface DocumentListPageProps<Summary extends DocumentSummary, Search extends DocumentSearch> {
  list: DocumentListDeclaration<Summary, Search>;
  search: Search;
  /** Moves the list to another page or filter, kept in the URL. */
  onSearch: (change: Partial<Search>) => void;
}

/**
 * The list of a Source Document: its status filter, date ranges with a warning when one is
 * inverted, its own filters, and the paged table of its documents.
 */
export function DocumentListPage<Summary extends DocumentSummary, Search extends DocumentSearch>(
  props: DocumentListPageProps<Summary, Search>,
) {
  return (
    <RequirePermission permission={documentPermission(props.list.document, 'read')}>
      <DocumentList {...props} />
    </RequirePermission>
  );
}

const statusOptions = documentStatusFilters.map((status) => ({
  value: status,
  label: status === 'all' ? text.allStatuses : messages.documentStatus[status],
}));

function DocumentList<Summary extends DocumentSummary, Search extends DocumentSearch>({
  list,
  search,
  onSearch,
}: DocumentListPageProps<Summary, Search>) {
  const { token } = theme.useToken();
  const { document, idPrefix, Filters } = list;
  const cycle = cycleText(document);
  const me = useMe();
  const valid = rangesValid(search, list.dateRanges);
  const query = useDocumentList(document, search, list.fetchList, valid);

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

  const columns: TableColumnsType<Summary> = [
    {
      title: cycle.codeLabel,
      key: 'code',
      render: (_, summary) => (
        <Link {...document.routes.detail(summary.id)}>{summary.number ?? summary.draft_code}</Link>
      ),
    },
    ...list.columns,
    {
      title: cycle.statusLabel,
      key: 'status',
      render: (_, summary) => <DocumentStatusTag status={summary.status} />,
    },
    ...list.amounts,
  ];
  const statusId = `${idPrefix}-status-filter`;
  const failed = loadFailed(query);

  return (
    <Card
      title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{list.text.title}</h1>}
      extra={
        can(me.data, documentPermission(document, 'create')) && (
          <ButtonLink primary {...document.routes.create}>
            {list.text.create}
          </ButtonLink>
        )
      }
    >
      <Form layout="inline" style={{ marginBottom: token.marginMD, rowGap: token.marginSM }}>
        {Filters !== undefined && <Filters search={search} onSearch={onSearch} />}
        <Form.Item label={cycle.statusLabel} htmlFor={statusId}>
          <Select
            id={statusId}
            aria-label={cycle.statusLabel}
            style={{ minWidth: 160 }}
            value={search.status}
            options={statusOptions}
            onChange={(status: string) => {
              onSearch(filterChange<Search>('status', status));
            }}
          />
        </Form.Item>
        {list.dateRanges.flatMap((range) =>
          [
            { name: range.from, label: range.fromLabel },
            { name: range.to, label: range.toLabel },
          ].map(({ name, label }) => {
            const id = `${idPrefix}-${name.replaceAll('_', '-')}`;
            const value = search[name];
            return (
              <Form.Item key={name} label={label} htmlFor={id}>
                <Input
                  id={id}
                  type="date"
                  value={typeof value === 'string' ? value : ''}
                  onChange={(event) => {
                    onSearch(filterChange<Search>(name, event.target.value));
                  }}
                />
              </Form.Item>
            );
          }),
        )}
      </Form>
      {!valid && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.invalidRange}
        />
      )}
      {failed && (
        <LoadFailed
          message={cycle.loadFailed}
          retry={[query]}
          style={{ marginBottom: token.marginMD }}
        />
      )}
      {/* A table with nothing loaded would claim there are no documents. */}
      {(!failed || hasOwnData(query)) && (
        <Table<Summary>
          rowKey="id"
          columns={columns}
          dataSource={valid ? listRows(query) : []}
          loading={query.isFetching}
          locale={{ emptyText: isFiltered(search) ? list.text.emptyFiltered : list.text.empty }}
          pagination={{
            current: search.page,
            pageSize: documentPageSize,
            total: valid ? (query.data?.total ?? 0) : 0,
            showSizeChanger: false,
            showTotal: (total) => list.text.total(total),
            onChange: (page) => {
              onSearch(pageChange<Search>(page));
            },
          }}
        />
      )}
    </Card>
  );
}
