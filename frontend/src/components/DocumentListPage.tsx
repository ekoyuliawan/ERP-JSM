import { useMemo } from 'react';

import { useMe } from '../hooks/useAuth';
import { useArrivalNotice } from '../hooks/useSaveOutcome';
import { useDocumentList } from '../hooks/useSourceDocument';
import type { DocumentListSummary, DocumentStatus, SettlementStatus } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import {
  activeFilterCount,
  askedSearch,
  chosenStatus,
  clearedFilters,
  widenedSearch,
  type DateRange,
  type DocumentSearch,
  documentPageSize,
  documentQueue,
  documentStatusFilters,
  filterChange,
  listQueueChange,
  pageChange,
  queueChange,
  queuedSearch,
  rangeChange,
  rangesValid,
  searchChange,
  shownSort,
  sortChange,
  statusChange,
  type TextFilter,
} from '../lib/documentSearch';
import { formatDateRange } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';
import { settlementStatuses } from '../lib/settlementSearch';
import { type SourceDocumentAdapter, cycleText, documentPermission } from '../lib/sourceDocuments';
import type { ListColumnWidth } from '../theme';
import { ChoiceFilter, type RefFilter, RefFilterSelect, refFilterValue } from './ChoiceFilter';
import { DocumentStatusLabel } from './DocumentStatusLabel';
import { type ListColumn, overdueColumn } from './documentColumns';
import type { ActiveFilter } from './FilterChips';
import { Forbidden } from './Forbidden';
import type { ListQueueOption } from './ListBar';
import { ListPage, type ListText } from './ListPage';
import { type ListRange, ListRangeFilter } from './ListRange';
import { RowLink } from './ListTable';
import { RequirePermission } from './RequirePermission';
import type { SelectChoice } from './SelectInput';
import { SettlementStanding } from './Settlement';

const text = messages.documentForm;
const listText = messages.documentList;

/** What every row of a document's list shows apart from its own columns. */
export interface DocumentSummary {
  id: string;
  draft_code: string;
  number?: string;
  status: DocumentStatus;
  currency: { minor_unit: number };
  /** Of a posted document that is owed, shown in place of its Document Status (ADR 0019). */
  settlement_status?: SettlementStatus | undefined;
  /** How long past its due date, where the server says so. */
  days_overdue?: number | undefined;
}

/** A date range the list filters on: what it is of, and the labels of its two inputs. */
export interface LabelledRange<Search> extends DateRange<Search> {
  label: string;
  fromLabel: string;
  toLabel: string;
}

/** The records a list narrows to, such as Pelanggan; `choices` stays undefined while they load. */
export type UseRefFilters<Search> = () => readonly RefFilter<TextFilter<Search>>[];

/** What a document declares about its list; the module holds the filters and the table. */
export interface DocumentListDeclaration<
  Summary extends DocumentSummary,
  Search extends DocumentSearch,
> {
  document: SourceDocumentAdapter<unknown>;
  text: ListText;
  /** Makes the filters' ids unique on the page, e.g. "sales-invoice". */
  idPrefix: string;
  fetchList: (
    search: Search,
  ) => Promise<{ items: Summary[]; total: number; summary?: DocumentListSummary }>;
  /** Its number names its Rekening Kas/Bank, such as PP/BCA1/2026/04/0011. */
  longCode?: boolean;
  /** Its own columns, between the code and the status: the party first, then the date. */
  columns: readonly ListColumn<Summary>[];
  /** Its Faktur Pajak and amounts, after the status. */
  amounts: readonly ListColumn<Summary>[];
  /** The first is on its button, any other among the filters. */
  dateRanges: readonly [LabelledRange<Search>, ...LabelledRange<Search>[]];
  /** Filters of its own, before the status, e.g. Pelanggan. */
  useRefFilters?: UseRefFilters<Search>;
  /** Its documents are owed, so the status filter also offers their Pelunasan (ADR 0019). */
  settles?: boolean;
  /** Its posted documents wait for their Faktur Pajak, which is a queue of its own. */
  awaitsTaxInvoice?: boolean;
  /**
   * The server searches, sorts and queues it, and adds it up over every page (#528): its search
   * holds `listOrderFilters`, and its columns name what each sorts by.
   */
  worklist?: {
    /** Says how many posted documents the sums are of; a list without it adds nothing up. */
    posted?: (count: number) => string;
    /** Its documents are not owed, so its only queue is Menunggu Posting. */
    submittedOnly?: true;
    /** The column the Total stands under; `total` when not said. */
    totalKey?: string;
  };
}

interface DocumentListPageProps<Summary extends DocumentSummary, Search extends DocumentSearch> {
  list: DocumentListDeclaration<Summary, Search>;
  search: Search;
  /** Moves the list to another page or filter, kept in the URL; `replace` adds no step to Back. */
  onSearch: (change: Partial<Search>, replace?: boolean) => void;
}

/**
 * The list of a Source Document: its queues, its filters with the status and date ranges, and the
 * paged table of its documents, each opened from anywhere on its row.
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

const queueOptions = [
  { value: 'all', label: listText.allQueue },
  { value: 'submitted', label: listText.submittedQueue },
];
const taxInvoiceQueueOptions = [
  ...queueOptions,
  { value: 'missing', label: listText.missingTaxInvoiceQueue },
];

/** The queues of a list the server queues, each with its count once the list is loaded. */
function listQueueOptions(
  counts: DocumentListSummary['queues'] | undefined,
  awaitsTaxInvoice: boolean,
  submittedOnly: boolean,
): ListQueueOption[] {
  return [
    { value: 'all', label: listText.allQueue, count: counts?.all },
    ...(submittedOnly
      ? []
      : [
          { value: 'OPEN', label: listText.openQueue, count: counts?.open },
          { value: 'OVERDUE', label: listText.overdueQueue, count: counts?.overdue, alert: true },
        ]),
    { value: 'SUBMITTED', label: listText.submittedQueue, count: counts?.submitted },
    ...(awaitsTaxInvoice
      ? [
          {
            value: 'NO_TAX_INVOICE',
            label: listText.missingTaxInvoiceQueue,
            count: counts?.no_tax_invoice,
          },
        ]
      : []),
  ];
}

const noRefFilters = () => [];

/** The columns of the list as its table takes them: the code first, the status before the amounts. */
function listColumns<Summary extends DocumentSummary, Search extends DocumentSearch>(
  {
    document,
    columns,
    amounts,
    longCode = false,
    settles = false,
  }: DocumentListDeclaration<Summary, Search>,
  overdue: boolean,
): readonly ListColumn<Summary>[] {
  const cycle = cycleText(document);
  const codeWidth: ListColumnWidth = longCode ? 'longCode' : 'code';
  return [
    {
      key: 'code',
      title: cycle.codeLabel,
      width: codeWidth,
      always: true,
      sortKey: 'code',
      render: ({ id, number, draft_code }) => (
        <RowLink id={id} to={document.routes.detail(id)}>
          {number ?? draft_code}
        </RowLink>
      ),
    },
    ...columns,
    ...(overdue ? [overdueColumn] : []),
    {
      key: 'status',
      title: cycle.statusLabel,
      width: settles ? 'settlement' : 'status',
      render: ({ status, settlement_status: settlement }) =>
        settlement === undefined ? (
          <DocumentStatusLabel status={status} />
        ) : (
          <SettlementStanding status={settlement} />
        ),
    },
    ...amounts,
  ];
}

const isVoided = ({ status }: DocumentSummary) => status === 'VOIDED';

function DocumentList<Summary extends DocumentSummary, Search extends DocumentSearch>({
  list,
  search: addressed,
  onSearch: moveList,
}: DocumentListPageProps<Summary, Search>) {
  const {
    document,
    idPrefix,
    useRefFilters = noRefFilters,
    settles = false,
    awaitsTaxInvoice = false,
    worklist,
  } = list;
  const search = worklist === undefined ? addressed : queuedSearch(addressed);
  const word = search.search?.trim() ?? '';
  const cycle = cycleText(document);
  const me = useMe();
  const refFilters = useRefFilters();
  const overdue = search.queue === 'OVERDUE';
  const columns = useMemo(() => listColumns(list, overdue), [list, overdue]);
  const detail = useMemo(
    () =>
      ({ id }: Summary) =>
        document.routes.detail(id),
    [document],
  );
  // A search looks over every date, so no range stands in its way.
  const valid = word !== '' || rangesValid(search, list.dateRanges);
  const query = useDocumentList(document, askedSearch(search), list.fetchList, valid);
  // What led here, such as a removed Draf, is said of the list as it was arrived at.
  const { notice, forget } = useArrivalNotice();
  const onSearch = (change: Partial<Search>, replace?: boolean) => {
    forget();
    moveList(change, replace);
  };
  const sortedBy = shownSort(search);
  const sort =
    worklist === undefined
      ? undefined
      : {
          value: sortedBy,
          onChange: (chosen: string) => {
            onSearch(sortChange(search, chosen));
          },
        };

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }

  // TextFilter says a key holds text, which TypeScript cannot see through the generic.
  const valueOf = (key: TextFilter<Search>) => String(search[key]);
  const filter = (key: TextFilter<Search>, value: string) => {
    onSearch(filterChange<Search>(key, value));
  };
  const chooseStatus = (status: string) => {
    onSearch(statusChange<Search>(status, settles));
  };
  const inputId = (key: string) => `${idPrefix}-${key.replaceAll('_', '-')}`;
  const [range, ...otherRanges] = list.dateRanges.map((declared): ListRange => ({
    label: declared.label,
    from: { id: inputId(declared.from), label: declared.fromLabel, value: valueOf(declared.from) },
    to: { id: inputId(declared.to), label: declared.toLabel, value: valueOf(declared.to) },
    onChange: ({ from = valueOf(declared.from), to = valueOf(declared.to) }) => {
      onSearch(rangeChange(declared, from, to));
    },
  }));
  if (range === undefined) {
    return null;
  }

  const widened = widenedSearch(addressed, list.dateRanges);
  const statuses = settles ? settlingStatusOptions : statusOptions;
  const status = chosenStatus(search);
  // Saring shows what the User or the address chose there, also where it is read as a queue.
  const chosenInFilter = chosenStatus(addressed);
  const queue =
    worklist === undefined
      ? documentQueue(search)
      : search.queue === ''
        ? 'all'
        : (search.queue ?? 'all');
  const summary = query.data?.summary;
  // Only a list with rows has a foot, whose currency the sums are in.
  const minorUnit = query.data?.items[0]?.currency.minor_unit ?? 0;
  const activeFilters: ActiveFilter[] = [
    ...refFilters.flatMap((ref) => {
      const id = valueOf(ref.field);
      return id === ''
        ? []
        : [
            {
              key: ref.field,
              label: ref.label,
              value: refFilterValue(ref, id),
              onRemove: () => {
                filter(ref.field, '');
              },
            },
          ];
    }),
    // A queue of a list the server does not queue says its status itself.
    ...(status === 'all' || queue === 'submitted'
      ? []
      : [
          {
            key: 'status',
            label: cycle.statusLabel,
            value: statuses.find(({ value }) => value === status)?.label ?? status,
            onRemove: () => {
              chooseStatus('all');
            },
          },
        ]),
    ...otherRanges.flatMap(({ label, from, to, onChange }) =>
      word !== '' || (from.value === '' && to.value === '')
        ? []
        : [
            {
              key: from.id,
              label,
              value: formatDateRange(from.value, to.value),
              onRemove: () => {
                onChange({ from: '', to: '' });
              },
            },
          ],
    ),
  ];

  return (
    <ListPage<Summary>
      list={idPrefix}
      text={list.text}
      loadFailed={cycle.loadFailed}
      create={
        can(me.data, documentPermission(document, 'create')) ? document.routes.create : undefined
      }
      notice={notice}
      query={query}
      columns={columns}
      detail={detail}
      muted={isVoided}
      queue={{
        value: queue,
        options:
          worklist === undefined
            ? awaitsTaxInvoice
              ? taxInvoiceQueueOptions
              : queueOptions
            : listQueueOptions(summary?.queues, awaitsTaxInvoice, worklist.submittedOnly === true),
        onChange: (chosen) => {
          onSearch(
            worklist === undefined
              ? queueChange(search, chosen)
              : listQueueChange(addressed, chosen),
          );
        },
      }}
      search={
        worklist === undefined
          ? undefined
          : {
              word: search.search ?? '',
              ...(widened !== undefined && {
                onWiden: () => {
                  onSearch(widened);
                },
              }),
              // A search reads every date, which the screen says when the address still has some.
              datesIgnored: list.dateRanges.some(
                ({ from, to }) => valueOf(from) !== '' || valueOf(to) !== '',
              ),
              onSearch: (typed) => {
                onSearch(searchChange<Search>(typed), true);
              },
            }
      }
      sort={sort}
      sums={
        worklist?.posted === undefined || summary === undefined
          ? undefined
          : {
              counted: worklist.posted(summary.posted.count),
              amounts: {
                [worklist.totalKey ?? 'total']: formatAmount(summary.posted.total, minorUnit),
                ...(worklist.submittedOnly !== true && {
                  outstanding: formatAmount(summary.posted.outstanding, minorUnit),
                }),
              },
            }
      }
      range={range}
      valid={valid}
      filters={
        <>
          {refFilters.map((ref) => (
            <RefFilterSelect
              key={ref.field}
              filter={ref}
              value={valueOf(ref.field)}
              onChange={(id) => {
                filter(ref.field, id);
              }}
            />
          ))}
          <ChoiceFilter
            id={`${idPrefix}-status-filter`}
            label={cycle.statusLabel}
            value={chosenInFilter}
            options={statuses}
            onChange={chooseStatus}
          />
          {otherRanges.map((other) => (
            <ListRangeFilter key={other.from.id} range={other} />
          ))}
        </>
      }
      activeFilters={activeFilters}
      filtered={activeFilterCount(search, list.dateRanges) > 0}
      onClear={() => {
        // Of the address itself, which may name a queue by a status.
        onSearch(clearedFilters(addressed));
      }}
      page={search.page}
      pageSize={documentPageSize}
      onPage={(page) => {
        onSearch(pageChange<Search>(page));
      }}
    />
  );
}
