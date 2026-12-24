import { Link, useNavigate } from '@tanstack/react-router';
import {
  Alert,
  Button,
  Flex,
  Form,
  Select,
  Table,
  theme,
  type TableColumnsType,
  Typography,
} from 'antd';
import type { ComponentType, MouseEvent } from 'react';

import { useMe } from '../hooks/useAuth';
import { useDocumentList } from '../hooks/useSourceDocument';
import type { DocumentStatus } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import {
  activeFilterCount,
  clearedFilters,
  type DateRange,
  type DocumentSearch,
  documentPageSize,
  documentStatusFilters,
  filterChange,
  isFiltered,
  pageChange,
  rangeChange,
  rangesValid,
  type TextFilter,
} from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { type SourceDocumentAdapter, cycleText, documentPermission } from '../lib/sourceDocuments';
import { ButtonLink } from './ButtonLink';
import { DateFilter, MonthPresets } from './DateFilter';
import styles from './DocumentListPage.module.css';
import { DocumentStatusTag } from './DocumentStatusTag';
import { Forbidden } from './Forbidden';
import { ListContent } from './ListContent';
import { NoData, Page } from './Page';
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

/** A date range the list filters on: what it is of, and the labels of its two inputs. */
export interface LabelledRange<Search> extends DateRange<Search> {
  label: string;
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

/**
 * Whether a click on a row asks to open its document: not one the link or control under it
 * answers, one asking for another tab, or the end of dragging over text to copy it.
 */
type RowClick = Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'target'>;

function opensRow(event: RowClick): boolean {
  return (
    !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) &&
    !(
      event.target instanceof Element && event.target.closest('a, button, input, label') !== null
    ) &&
    (window.getSelection()?.isCollapsed ?? true)
  );
}

function DocumentList<Summary extends DocumentSummary, Search extends DocumentSearch>({
  list,
  search,
  onSearch,
}: DocumentListPageProps<Summary, Search>) {
  const { token } = theme.useToken();
  const { document, idPrefix, Filters } = list;
  const cycle = cycleText(document);
  const me = useMe();
  const navigate = useNavigate();
  const valid = rangesValid(search, list.dateRanges);
  const query = useDocumentList(document, search, list.fetchList, valid);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (me.data === undefined) {
    return (
      <Page title={list.text.title} loading>
        {null}
      </Page>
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
  const filterCount = activeFilterCount(search, list.dateRanges);

  return (
    <Page
      title={list.text.title}
      actions={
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
        {list.dateRanges.map((range) => {
          const bound = (name: TextFilter<Search>) => String(search[name]);
          return (
            // One block, so a range turns to the next line with its Bulan ini and Bulan lalu.
            <Flex key={range.from} wrap style={{ rowGap: token.marginSM }}>
              {[
                { name: range.from, label: range.fromLabel },
                { name: range.to, label: range.toLabel },
              ].map(({ name, label }) => (
                <DateFilter
                  key={name}
                  id={`${idPrefix}-${name.replaceAll('_', '-')}`}
                  label={label}
                  value={bound(name)}
                  onChange={(date) => {
                    onSearch(filterChange<Search>(name, date));
                  }}
                />
              ))}
              <MonthPresets
                label={range.label}
                from={bound(range.from)}
                to={bound(range.to)}
                onChange={(from, to) => {
                  onSearch(rangeChange(range, from, to));
                }}
              />
            </Flex>
          );
        })}
        {filterCount > 0 && (
          <Form.Item>
            <Flex align="center" gap={token.marginSM}>
              <Typography.Text type="secondary">{text.activeFilters(filterCount)}</Typography.Text>
              <Button
                onClick={() => {
                  onSearch(clearedFilters(search));
                }}
              >
                {text.clearFilters}
              </Button>
            </Flex>
          </Form.Item>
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
      <ListContent message={cycle.loadFailed} query={query} asked={valid}>
        {(shown) => (
          <Table<Summary>
            {...shown}
            rowKey="id"
            columns={columns}
            scroll={{ x: 'max-content' }}
            rowClassName={styles.row ?? ''}
            onRow={({ id }) => ({
              onClick: (event) => {
                if (opensRow(event)) {
                  void navigate(document.routes.detail(id));
                }
              },
            })}
            locale={{
              emptyText: (
                <NoData filtered={isFiltered(search)}>
                  {isFiltered(search) ? list.text.emptyFiltered : list.text.empty}
                </NoData>
              ),
            }}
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
      </ListContent>
    </Page>
  );
}
