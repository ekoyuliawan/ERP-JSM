import { useMemo } from 'react';

import { useMe } from '../hooks/useAuth';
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
  documentQueue,
  documentStatusFilters,
  filterChange,
  pageChange,
  queueChange,
  rangeChange,
  rangesValid,
  statusChange,
  type TextFilter,
} from '../lib/documentSearch';
import { formatDateRange } from '../lib/dates';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { settlementStatuses } from '../lib/settlementSearch';
import { type SourceDocumentAdapter, cycleText, documentPermission } from '../lib/sourceDocuments';
import type { ListColumnWidth } from '../theme';
import { ChoiceFilter, type RefFilter, RefFilterSelect, refFilterValue } from './ChoiceFilter';
import { DocumentStatusLabel } from './DocumentStatusLabel';
import type { ListColumn } from './documentColumns';
import type { ActiveFilter } from './FilterChips';
import { Forbidden } from './Forbidden';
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
  fetchList: (search: Search) => Promise<{ items: Summary[]; total: number }>;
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
}

interface DocumentListPageProps<Summary extends DocumentSummary, Search extends DocumentSearch> {
  list: DocumentListDeclaration<Summary, Search>;
  search: Search;
  /** Moves the list to another page or filter, kept in the URL. */
  onSearch: (change: Partial<Search>) => void;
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

const noRefFilters = () => [];

/** The columns of the list as its table takes them: the code first, the status before the amounts. */
function listColumns<Summary extends DocumentSummary, Search extends DocumentSearch>({
  document,
  columns,
  amounts,
  longCode = false,
  settles = false,
}: DocumentListDeclaration<Summary, Search>): readonly ListColumn<Summary>[] {
  const cycle = cycleText(document);
  const codeWidth: ListColumnWidth = longCode ? 'longCode' : 'code';
  return [
    {
      key: 'code',
      title: cycle.codeLabel,
      width: codeWidth,
      always: true,
      render: ({ id, number, draft_code }) => (
        <RowLink id={id} to={document.routes.detail(id)}>
          {number ?? draft_code}
        </RowLink>
      ),
    },
    ...columns,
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
  search,
  onSearch: moveList,
}: DocumentListPageProps<Summary, Search>) {
  const {
    document,
    idPrefix,
    useRefFilters = noRefFilters,
    settles = false,
    awaitsTaxInvoice = false,
  } = list;
  const cycle = cycleText(document);
  const me = useMe();
  const refFilters = useRefFilters();
  const columns = useMemo(() => listColumns(list), [list]);
  const detail = useMemo(
    () =>
      ({ id }: Summary) =>
        document.routes.detail(id),
    [document],
  );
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

  const statuses = settles ? settlingStatusOptions : statusOptions;
  const status = chosenStatus(search);
  const queue = documentQueue(search);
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
    // A queue says its status itself.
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
      from.value === '' && to.value === ''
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
        options: awaitsTaxInvoice ? taxInvoiceQueueOptions : queueOptions,
        onChange: (chosen) => {
          onSearch(queueChange(search, chosen));
        },
      }}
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
            value={status}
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
        onSearch(clearedFilters(search));
      }}
      page={search.page}
      pageSize={documentPageSize}
      onPage={(page) => {
        onSearch(pageChange<Search>(page));
      }}
    />
  );
}
