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
import { type ComponentType, type MouseEvent, useState } from 'react';

import { useMe } from '../hooks/useAuth';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { usePopupAtPointerDown } from '../hooks/usePopupAtPointerDown';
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

interface RangeFilterProps<Search> {
  range: LabelledRange<Search>;
  idPrefix: string;
  search: Search;
  onSearch: (change: Partial<Search>) => void;
  /** Goes up when every filter is lifted. */
  cleared: number;
}

/** The two dates of a range and its Bulan ini and Bulan lalu. */
function RangeFilter<Search extends DocumentSearch>({
  range,
  idPrefix,
  search,
  onSearch,
  cleared,
}: RangeFilterProps<Search>) {
  const { token } = theme.useToken();
  // Counts presses of a preset, which replaces whatever the two inputs hold.
  const [preset, setPreset] = useState(0);
  const bound = (name: TextFilter<Search>) => String(search[name]);
  return (
    // One block, so a range turns to the next line with its Bulan ini and Bulan lalu.
    <Flex wrap style={{ rowGap: token.marginSM }}>
      {[
        { name: range.from, label: range.fromLabel },
        { name: range.to, label: range.toLabel },
      ].map(({ name, label }) => (
        <DateFilter
          // A new one drops what was typed that is no date, which the value alone does not say.
          key={`${name}-${String(cleared)}-${String(preset)}`}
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
          setPreset((times) => times + 1);
          onSearch(rangeChange(range, from, to));
        }}
      />
    </Flex>
  );
}

/**
 * The list of a Source Document: its own filters, the status filter, date ranges with Bulan ini
 * and Bulan lalu and a warning when one is inverted, the way to lift every filter, and the paged
 * table of its documents, each opened from anywhere on its row.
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

type RowClick = Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'target'>;

/**
 * Whether a click on a row asks to open its document: not one the link or control under it
 * answers, one asking for another tab, or the end of dragging over text to copy it.
 */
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
  const keepFocus = useKeepFocusInPage();
  const popupWasOpen = usePopupAtPointerDown();
  // Counts Hapus semua filter, which also drops what the date inputs hold that is no date.
  const [cleared, setCleared] = useState(0);
  const valid = rangesValid(search, list.dateRanges);
  const query = useDocumentList(document, search, list.fetchList, valid);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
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
  const filtered = filterCount > 0;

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
        {list.dateRanges.map((range) => (
          <RangeFilter
            key={range.from}
            range={range}
            idPrefix={idPrefix}
            search={search}
            onSearch={onSearch}
            cleared={cleared}
          />
        ))}
        {filtered && (
          // The button goes once pressed: the focus then stays in the page.
          <div ref={keepFocus}>
            <Form.Item>
              <Flex align="center" gap={token.marginSM}>
                <Typography.Text type="secondary">
                  {text.activeFilters(filterCount)}
                </Typography.Text>
                <Button
                  onClick={() => {
                    setCleared((times) => times + 1);
                    onSearch(clearedFilters(search));
                  }}
                >
                  {text.clearFilters}
                </Button>
              </Flex>
            </Form.Item>
          </div>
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
                if (!popupWasOpen.current && opensRow(event)) {
                  void navigate(document.routes.detail(id));
                }
              },
            })}
            locale={{
              emptyText: (
                <NoData filtered={filtered}>
                  {filtered ? list.text.emptyFiltered : list.text.empty}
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
