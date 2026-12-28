import { Link, useNavigate } from '@tanstack/react-router';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { Alert, Form, Table, theme, type TableColumnsType } from 'antd';
import { type ComponentType, type MouseEvent, useState } from 'react';

import { useMe } from '../hooks/useAuth';
import { usePopupAtPointerDown } from '../hooks/usePopupAtPointerDown';
import { useArrivalNotice } from '../hooks/useSaveOutcome';
import { useDocumentList } from '../hooks/useSourceDocument';
import type { DocumentStatus, SettlementStatus } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import {
  activeFilterCount,
  chosenStatus,
  clearedFilters,
  type DateRange,
  type DocumentSearch,
  documentPageSize,
  documentStatusFilters,
  filterChange,
  pageChange,
  rangeChange,
  rangesValid,
  statusChange,
  type TextFilter,
} from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { settlementStatuses } from '../lib/settlementSearch';
import { can } from '../lib/permissions';
import { type SourceDocumentAdapter, cycleText, documentPermission } from '../lib/sourceDocuments';
import { ActiveFilters } from './ActiveFilters';
import { ButtonLink } from './ButtonLink';
import { DateRangeFilter } from './DateFilter';
import styles from './DocumentListPage.module.css';
import filterStyles from './FilterRow.module.css';
import { DocumentStatusLabel } from './DocumentStatusLabel';
import { FilterRow } from './FilterRow';
import { Forbidden } from './Forbidden';
import { ListContent } from './ListContent';
import { owedRowClass } from './listColumns';
import { tableContent } from './LoadOutline';
import { NoData, Page } from './Page';
import { codeClass, mutedRowClass, pageTableLook } from './pageTable';
import { RequirePermission } from './RequirePermission';
import { ResultAnnouncement } from './ResultAnnouncement';
import { type SelectChoice, SelectInput } from './SelectInput';
import { SettlementStanding } from './Settlement';
import { SuccessMessage } from './SuccessMessage';

const text = messages.documentForm;

/** What every row of a document's list shows apart from its own columns. */
export interface DocumentSummary {
  id: string;
  draft_code: string;
  number?: string;
  status: DocumentStatus;
  currency: { minor_unit: number };
  /** Of a posted document that is owed, shown in place of its Document Status (ADR 0019). */
  settlement_status?: SettlementStatus | undefined;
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
  /** Its documents are owed, so the status filter also offers their Pelunasan (ADR 0019). */
  settles?: boolean;
  /** Filters of its own after the date ranges, such as a checkbox. */
  LastFilters?: ComponentType<DocumentFiltersProps<Search>>;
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
  // Counts presses of a preset, which replaces whatever the two inputs hold.
  const [preset, setPreset] = useState(0);
  const dateOf = (name: TextFilter<Search>) => String(search[name]);
  const inputFor = (name: TextFilter<Search>, label: string, placeholder: string) => ({
    id: `${idPrefix}-${name.replaceAll('_', '-')}`,
    label,
    placeholder,
    value: dateOf(name),
    onChange: (date: string) => {
      onSearch(filterChange<Search>(name, date));
    },
  });
  return (
    <DateRangeFilter
      resetKey={`${String(cleared)}-${String(preset)}`}
      label={range.label}
      from={inputFor(range.from, range.fromLabel, text.rangeFrom)}
      to={inputFor(range.to, range.toLabel, text.rangeTo)}
      onRange={(from, to) => {
        setPreset((times) => times + 1);
        onSearch(rangeChange(range, from, to));
      }}
    />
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

const statusOptions: SelectChoice<string>[] = documentStatusFilters.map((status) => ({
  value: status,
  label: status === 'all' ? text.allStatuses : messages.documentStatus[status],
}));

/** The status filter of a list of documents that are owed: what Diposting splits into follows it. */
const settlingStatusOptions = statusOptions.flatMap((option) =>
  option.value === 'POSTED'
    ? [
        option,
        ...settlementStatuses.map((status) => ({
          value: status,
          label: messages.settlement.status[status],
        })),
      ]
    : [option],
);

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
  onSearch: moveList,
}: DocumentListPageProps<Summary, Search>) {
  const { token } = theme.useToken();
  const { document, idPrefix, Filters, LastFilters, settles = false } = list;
  const cycle = cycleText(document);
  const me = useMe();
  const navigate = useNavigate();
  const popupWasOpen = usePopupAtPointerDown();
  // Counts Hapus semua filter, which also drops what the date inputs hold that is no date.
  const [cleared, setCleared] = useState(0);
  const valid = rangesValid(search, list.dateRanges);
  const query = useDocumentList(document, search, list.fetchList, valid);
  // What led here, such as a removed Draf, is said of the list as it was arrived at.
  const { notice, forget } = useArrivalNotice();
  const onSearch = (change: Partial<Search>) => {
    forget();
    moveList(change);
  };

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
        <Link {...document.routes.detail(summary.id)} className={codeClass}>
          {summary.number ?? summary.draft_code}
        </Link>
      ),
    },
    ...list.columns,
    {
      title: cycle.statusLabel,
      key: 'status',
      render: (_, summary) =>
        summary.settlement_status === undefined ? (
          <DocumentStatusLabel status={summary.status} />
        ) : (
          <SettlementStanding status={summary.settlement_status} />
        ),
    },
    ...list.amounts,
  ];
  const statusId = `${idPrefix}-status-filter`;
  const filterCount = activeFilterCount(search, list.dateRanges);
  const filtered = filterCount > 0;
  // What the empty table shows, and what is said of no result.
  const emptyText = filtered ? list.text.emptyFiltered : list.text.empty;

  return (
    <Page
      title={list.text.title}
      actions={
        can(me.data, documentPermission(document, 'create')) && (
          <ButtonLink primary icon={<PlusIcon aria-hidden />} {...document.routes.create}>
            {list.text.create}
          </ButtonLink>
        )
      }
    >
      {notice !== undefined && <SuccessMessage message={notice} />}
      <FilterRow>
        {Filters !== undefined && <Filters search={search} onSearch={onSearch} />}
        <Form.Item label={cycle.statusLabel} htmlFor={statusId}>
          <SelectInput
            id={statusId}
            aria-label={cycle.statusLabel}
            className={(settles ? styles.settling : filterStyles.status) ?? ''}
            value={chosenStatus(search)}
            options={settles ? settlingStatusOptions : statusOptions}
            // Room for every choice of the longer list, none scrolled or cut off.
            listHeight={320}
            popupMatchSelectWidth={false}
            onChange={(status: string) => {
              onSearch(statusChange<Search>(status, settles));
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
        {LastFilters !== undefined && <LastFilters search={search} onSearch={onSearch} />}
        <ActiveFilters
          count={filterCount}
          onClear={() => {
            setCleared((times) => times + 1);
            onSearch(clearedFilters(search));
          }}
        />
      </FilterRow>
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
            {...tableContent(shown, <NoData filtered={filtered}>{emptyText}</NoData>)}
            rowKey="id"
            columns={columns}
            scroll={{ x: 'max-content' }}
            {...pageTableLook}
            rowClassName={({ status }) =>
              [styles.row, settles && owedRowClass, status === 'VOIDED' && mutedRowClass]
                .filter(Boolean)
                .join(' ')
            }
            onRow={({ id }) => ({
              onClick: (event) => {
                if (!popupWasOpen.current && opensRow(event)) {
                  void navigate(document.routes.detail(id));
                }
              },
            })}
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
      <ResultAnnouncement query={query} total={list.text.total} empty={emptyText} />
    </Page>
  );
}
