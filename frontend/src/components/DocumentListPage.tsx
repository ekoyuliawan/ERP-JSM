import { ExportIcon } from '@phosphor-icons/react/dist/csr/Export';
import { Button } from 'antd';
import { useId, useMemo } from 'react';

import { useActionFocus } from '../hooks/useActionFocus';
import { useMe } from '../hooks/useAuth';
import { useBulkSubmit } from '../hooks/useBulkSubmit';
import { useListSelection } from '../hooks/useListSelection';
import { useCodeRoom } from '../hooks/useCodeRoom';
import { useExcelExport } from '../hooks/useReportExports';
import { useArrivalNotice } from '../hooks/useSaveOutcome';
import { useDocumentList } from '../hooks/useSourceDocument';
import type {
  ApprovalState,
  DocumentListSummary,
  DocumentStatus,
  SettlementStatus,
} from '../lib/api/client';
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
  documentStatusFilters,
  filterChange,
  flagOff,
  listQueueChange,
  pageChange,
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
import { exportListQuery } from '../lib/documentExport';
import { documentStanding } from '../lib/documentStatus';
import { exportFailure } from '../lib/exportFailure';
import { messages } from '../lib/messages';
import { formatAmount, sumAmounts } from '../lib/money';
import { can } from '../lib/permissions';
import { settlementStatuses } from '../lib/settlementSearch';
import {
  type SourceDocumentAdapter,
  cycleText,
  documentPermission,
  isPrintable,
  isPrintedType,
} from '../lib/sourceDocuments';
import type { ListColumnWidth } from '../theme';
import { ChoiceFilter, type RefFilter, RefFilterSelect, refFilterValue } from './ChoiceFilter';
import { DocumentStatusLabel } from './DocumentStatusLabel';
import { type ListColumn, overdueColumn } from './documentColumns';
import type { ActiveFilter } from './FilterChips';
import { Forbidden } from './Forbidden';
import { ListAnswers } from './ListAnswers';
import type { ListQueueOption } from './ListBar';
import { ListPage, type ListText } from './ListPage';
import { type ListRange, ListRangeFilter } from './ListRange';
import { RowLink } from './ListTable';
import { PrintLink } from './PrintLink';
import { RequirePermission } from './RequirePermission';
import type { SelectChoice } from './SelectInput';
import { SelectionBar } from './SelectionBar';
import { SettlementStanding } from './Settlement';

const text = messages.documentForm;
const listText = messages.documentList;

/** What every row of a document's list shows apart from its own columns. */
export interface DocumentSummary {
  id: string;
  draft_code: string;
  number?: string;
  status: DocumentStatus;
  /** Of a Diajukan one whose kind needs an Approval. */
  approval_state?: ApprovalState | undefined;
  currency: { minor_unit: number };
  /** Of a posted document that is owed, shown in place of its Document Status (ADR 0019). */
  settlement_status?: SettlementStatus | undefined;
  /** Of a Draf sent back and not submitted since. */
  returned?: boolean | undefined;
  /** Of a Draf saved before it is complete. */
  provisional?: boolean | undefined;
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
  document: SourceDocumentAdapter<{ version: number }>;
  /** `noun` is one of its documents, said after a count, such as "faktur". */
  text: ListText & { noun: string };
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
  worklist: {
    /** Says how many posted documents the sums are of; a list without it adds nothing up. */
    posted?: (count: number) => string;
    /** Its documents are not owed, so its only queue is Menunggu Posting. */
    submittedOnly?: true;
    /** It also has the queue Belum dibalik (Jurnal Umum). */
    unreversed?: true;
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

/** The queues of a list the server queues, each with its count once the list is loaded. */
function listQueueOptions(
  counts: DocumentListSummary['queues'] | undefined,
  awaitsTaxInvoice: boolean,
  {
    submittedOnly = false,
    unreversed = false,
  }: { submittedOnly?: boolean | undefined; unreversed?: boolean | undefined },
  chosen: string,
  mayApprove: boolean,
): ListQueueOption[] {
  // Counted only for a kind that needs an Approval. A chosen one keeps its tab even so, so that the
  // list never hides what it is filtered by. Before the first answer, whoever may approve the kind
  // has the tab already, so no other moves when it arrives (#711).
  const approvable =
    chosen === 'AWAITING_APPROVAL' ||
    (counts === undefined ? mayApprove : counts.awaiting_approval !== undefined);
  return [
    { value: 'all', label: listText.allQueue, count: counts?.all },
    ...(submittedOnly
      ? []
      : [
          { value: 'OPEN', label: listText.openQueue, count: counts?.open },
          { value: 'OVERDUE', label: listText.overdueQueue, count: counts?.overdue, alert: true },
        ]),
    ...(approvable
      ? [
          {
            value: 'AWAITING_APPROVAL',
            label: listText.approvalQueue,
            count: counts?.awaiting_approval,
          },
        ]
      : []),
    { value: 'SUBMITTED', label: listText.submittedQueue, count: counts?.submitted },
    ...(unreversed
      ? [{ value: 'UNREVERSED', label: listText.unreversedQueue, count: counts?.unreversed }]
      : []),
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
  /** Whether a Draf sent back is among the rows, whose status takes more room. */
  sentBack: boolean,
  /** Whether a Draf saved incomplete is, whose status takes more room still. */
  incomplete: boolean,
  /** What the longest number on the page needs. */
  codeRoom: number,
): readonly ListColumn<Summary>[] {
  const cycle = cycleText(document);
  const codeWidth: ListColumnWidth = longCode ? 'longCode' : 'code';
  return [
    {
      key: 'code',
      title: cycle.codeLabel,
      width: codeWidth,
      least: codeRoom,
      always: true,
      sortKey: 'code',
      words: ({ number, draft_code }) => number ?? draft_code,
      weight: 'strong',
      lends: true,
      render: ({ id, number, draft_code }) => (
        <RowLink id={id} to={document.routes.detail(id)} isNumber>
          {number ?? draft_code}
        </RowLink>
      ),
    },
    ...columns,
    ...(overdue ? [overdueColumn] : []),
    {
      key: 'status',
      title: cycle.statusLabel,
      width: settles
        ? 'settlement'
        : incomplete
          ? 'incompleteStatus'
          : sentBack
            ? 'returnedStatus'
            : 'status',
      words: ({
        status,
        approval_state: approval,
        settlement_status: settlement,
        returned,
        provisional,
      }) =>
        settlement === undefined
          ? documentStanding({ status, approval, returned, provisional }).name
          : messages.settlement.status[settlement],
      weight: 'medium',
      mark: true,
      lends: true,
      render: ({
        status,
        approval_state: approval,
        settlement_status: settlement,
        returned,
        provisional,
      }) =>
        settlement === undefined ? (
          <DocumentStatusLabel
            status={status}
            approval={approval}
            returned={returned}
            provisional={provisional}
          />
        ) : (
          <SettlementStanding status={settlement} />
        ),
    },
    ...amounts,
  ];
}

const isVoided = ({ status }: DocumentSummary) => status === 'VOIDED';

/**
 * How the foot counts a list that holds nothing posted, whose sums of the posted ones would read as
 * zero: a queue of Diajukan ones, a status other than Diposting, or the Draf sent back. Undefined
 * for any other list, which adds up what is posted.
 */
function unpostedCount(
  queue: string,
  { status, returned }: DocumentSearch,
): ((total: number, noun: string) => string) | undefined {
  if (queue === 'AWAITING_APPROVAL') {
    return listText.waitingApproval;
  }
  if (queue === 'SUBMITTED') {
    return listText.waitingPosting;
  }
  if (returned === true) {
    return listText.returnedCount;
  }
  if (status === 'all' || status === 'POSTED') {
    return undefined;
  }
  return (total, noun) => listText.ofStatus(total, noun, messages.documentStatus[status]);
}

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
  const search = queuedSearch(addressed);
  const word = search.search?.trim() ?? '';
  const cycle = cycleText(document);
  const me = useMe();
  const refFilters = useRefFilters();
  const overdue = search.queue === 'OVERDUE';
  const detail = useMemo(
    () =>
      ({ id }: Summary) =>
        document.routes.detail(id),
    [document],
  );
  // A search looks over every date, so no range stands in its way.
  const valid = word !== '' || rangesValid(search, list.dateRanges);
  const { query, lastList } = useDocumentList(document, askedSearch(search), list.fetchList, valid);
  // While the list loads, its tabs are as this session last saw them; once it fails, no count.
  const queueCounts = query.isError ? undefined : (query.data ?? lastList)?.summary?.queues;
  // What led here, such as a removed Draf, is said of the list as it was arrived at.
  const { notice, forget } = useArrivalNotice();
  const rows = valid ? (query.data?.items ?? []) : [];
  const sentBack = rows.some(({ returned }) => returned === true);
  const incomplete = rows.some(
    ({ status, provisional, returned }) =>
      status === 'DRAFT' && provisional === true && returned !== true,
  );
  const codeRoom = useCodeRoom(rows.map((row) => row.number ?? row.draft_code));
  const columns = useMemo(
    () => listColumns(list, overdue, sentBack, incomplete, codeRoom),
    [list, overdue, sentBack, incomplete, codeRoom],
  );
  // The choice is of the rows on the page: another page, queue, or filter has none.
  const selection = useListSelection(JSON.stringify(askedSearch(search)), rows);
  const { submit, at, result } = useBulkSubmit(document);
  const { sentFrom, mayFocus } = useActionFocus();
  const exported = useExcelExport((ids: readonly string[] | undefined) =>
    document.api.export(
      exportListQuery(askedSearch(search), ids),
      `${document.label.replaceAll('/', '-')}.xlsx`,
    ),
  );
  const selectAllId = useId();
  const onSearch = (change: Partial<Search>, replace?: boolean) => {
    forget();
    // What an action answered was about the rows now left.
    if (!submit.isPending) {
      submit.reset();
    }
    if (!exported.isPending) {
      exported.reset();
    }
    moveList(change, replace);
  };
  const sortedBy = shownSort(search);
  const sort = {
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

  const { selected } = selection;
  const { noun } = list.text;
  const code = (row: Summary) => row.number ?? row.draft_code;
  const totalColumn = list.amounts.find(({ key }) => key === (worklist.totalKey ?? 'total'));
  // As the foot counts them, a Dibatalkan document adds nothing.
  const chosenTotal = formatAmount(
    sumAmounts(
      selected.flatMap((row) =>
        isVoided(row) || totalColumn?.amountOf === undefined ? [] : [totalColumn.amountOf(row)],
      ),
    ),
    selected[0]?.currency.minor_unit ?? 0,
  );
  const drafts = can(me.data, documentPermission(document, 'submit'))
    ? selected.filter(({ status }) => status === 'DRAFT')
    : [];
  const printed = isPrintedType(document.type) ? selected.filter(isPrintable) : [];
  const printType = isPrintedType(document.type) ? document.type : undefined;
  const exporting = exported.variables?.length ?? query.data?.total ?? 0;

  const widened = widenedSearch(addressed, list.dateRanges);
  const statuses = settles ? settlingStatusOptions : statusOptions;
  const status = chosenStatus(search);
  // Saring shows what the User or the address chose there, also where it is read as a queue.
  const chosenInFilter = chosenStatus(addressed);
  const queue = search.queue === '' ? 'all' : (search.queue ?? 'all');
  const queueOptions = listQueueOptions(
    queueCounts,
    awaitsTaxInvoice,
    worklist,
    queue,
    can(me.data, documentPermission(document, 'approve')),
  );
  const summary = query.data?.summary;
  // What the tab chosen is called, which an empty list names; none where all are shown.
  const queueName =
    queue === 'all' ? undefined : queueOptions.find(({ value }) => value === queue)?.label;
  const countOnly = unpostedCount(queue, search);
  // Only a list with rows has a foot, whose currency the sums are in.
  const minorUnit = query.data?.items[0]?.currency.minor_unit ?? 0;
  const activeFilters: ActiveFilter[] = [
    ...(search.mine === true
      ? [
          {
            key: 'mine',
            label: listText.madeByLabel,
            value: listText.madeByMe,
            onRemove: () => {
              onSearch(flagOff<Search>('mine'));
            },
          },
        ]
      : []),
    ...(search.returned === true
      ? [
          {
            key: 'returned',
            label: listText.returnedLabel,
            value: listText.returnedOnly,
            onRemove: () => {
              onSearch(flagOff<Search>('returned'));
            },
          },
        ]
      : []),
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
    ...(status === 'all'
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
      text={{
        ...list.text,
        ...(countOnly !== undefined && { total: (total: number) => countOnly(total, noun) }),
        ...(queueName !== undefined && {
          emptyQueue: listText.emptyQueue(list.text.title, queueName),
        }),
      }}
      loadFailed={cycle.loadFailed}
      create={
        can(me.data, documentPermission(document, 'create')) ? document.routes.create : undefined
      }
      actions={
        <Button
          icon={<ExportIcon aria-hidden />}
          loading={exported.isPending && exported.variables === undefined}
          disabled={!valid || query.data === undefined || exported.isPending}
          onClick={() => {
            exported.mutate(undefined);
          }}
        >
          {selected.length === 0 ? listText.exportList : listText.exportAll}
        </Button>
      }
      answers={
        <ListAnswers
          preparing={exported.isPending ? listText.preparingExport(exporting, noun) : undefined}
          exportFailed={exported.isError ? exportFailure(exported.error) : undefined}
          submitting={
            submit.isPending ? listText.submitting(at, submit.variables.length, noun) : undefined
          }
          submitted={result}
          noun={noun}
          detail={document.routes.detail}
          lineError={cycle.lineError}
          mayFocus={mayFocus}
        />
      }
      selection={{
        keys: selection.keys,
        onChange: selection.choose,
        rowCode: code,
        allId: selectAllId,
        bar: (
          <SelectionBar
            chosen={listText.chosen(selected.length, noun)}
            total={chosenTotal}
            focusTo={selectAllId}
            onClear={() => {
              selection.choose([]);
            }}
          >
            {drafts.length > 0 && (
              <Button
                loading={submit.isPending}
                onClick={() => {
                  // The bar leaves once they are submitted, and the focus with it.
                  sentFrom(window.document.getElementById(selectAllId));
                  const { keys, drop } = selection;
                  submit.mutate(
                    drafts.map((row) => ({ id: row.id, code: code(row) })),
                    {
                      onSuccess: () => {
                        drop(keys);
                      },
                    },
                  );
                }}
              >
                {listText.submitChosen(drafts.length, noun)}
              </Button>
            )}
            {printType !== undefined && printed.length > 0 && (
              <PrintLink
                to="/print/documents"
                search={{ type: printType, ids: printed.map(({ id }) => id) }}
              >
                {listText.printChosen(printed.length, noun)}
              </PrintLink>
            )}
            <Button
              icon={<ExportIcon aria-hidden />}
              loading={exported.isPending && exported.variables !== undefined}
              disabled={exported.isPending}
              onClick={() => {
                exported.mutate(selection.keys);
              }}
            >
              {listText.exportChosen(selected.length, noun)}
            </Button>
          </SelectionBar>
        ),
      }}
      notice={notice}
      query={query}
      columns={columns}
      detail={detail}
      muted={isVoided}
      queue={{
        value: queue,
        options: queueOptions,
        failed: query.isError,
        counting: query.isFetching,
        onChange: (chosen) => {
          onSearch(listQueueChange(addressed, chosen));
        },
      }}
      search={{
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
      }}
      sort={sort}
      sums={
        countOnly !== undefined ||
        worklist.posted === undefined ||
        summary === undefined ||
        // Nothing posted among what is shown: its sums would read as zero (#711).
        summary.posted.count === 0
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
      filtered={activeFilterCount({ ...search, queue: '' }, list.dateRanges) > 0}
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
