import type { UseQueryResult } from '@tanstack/react-query';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { FunnelIcon } from '@phosphor-icons/react/dist/csr/Funnel';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { TrayIcon } from '@phosphor-icons/react/dist/csr/Tray';
import { Alert, Button, Space, Typography } from 'antd';
import { type ReactNode, useId, useMemo } from 'react';

import { usePageHelp } from '../hooks/useScreenShortcuts';
import { useListCellPadding, useListWidths } from '../hooks/useContentTheme';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { useListView } from '../hooks/useListView';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useColumnNeed, useFittedColumns } from '../hooks/useFittedColumns';
import { useScrollbarRoom } from '../hooks/useScrollbarRoom';
import { formatDateRange } from '../lib/dates';
import { below1200Query, listNameLeast, windowQueries } from '../theme';
import { messages } from '../lib/messages';
import { listRows } from '../lib/queryState';
import type { Destination } from '../lib/sourceDocuments';
import type { HelpEntry } from '../lib/pageHelp';
import { ButtonLink } from './ButtonLink';
import { CenteredNotice } from './CenteredNotice';
import { columnWidth, type ListColumn } from './documentColumns';
import { type ActiveFilter, FilterChips } from './FilterChips';
import { Amount } from './Amount';
import { ListBar, ListControls, type ListQueue } from './ListBar';
import { ListFoot } from './ListFoot';
import styles from './ListPage.module.css';
import type { ListRange } from './ListRange';
import { ListSearch, type ListSearchControl } from './ListSearch';
import { type ListSelection, type ListSort, ListTable } from './ListTable';
import { LoadedContent } from './LoadedContent';
import { Page } from './Page';
import { ResultAnnouncement } from './ResultAnnouncement';
import { SuccessMessage } from './SuccessMessage';

const text = messages.documentList;

/** The texts of one list, from the messages of its documents. */
export interface ListText {
  title: string;
  empty: string;
  emptyFiltered: string;
  /** In place of `empty` on a queue with nothing waiting, which no filter emptied. */
  emptyQueue?: string | undefined;
  total: (total: number) => string;
  /** Of a list where a new one is made. */
  create?: string;
}

interface ListPageProps<Row extends { id: string }> {
  /** Names the list where the browser keeps how the User set its columns and rows. */
  list: string;
  /** What Bantuan says of it; that of any list where left out. */
  help?: readonly HelpEntry[];
  text: ListText;
  loadFailed: string;
  /** Where a new one is made; undefined for a User who may not. */
  create: Destination | undefined;
  /** What led here, such as a removed Draf. */
  notice?: string | undefined;
  query: UseQueryResult<{ items: Row[]; total: number }>;
  columns: readonly ListColumn<Row>[];
  /** The page of a row's record; undefined for a User who may not open it. */
  detail: ((row: Row) => Destination) | undefined;
  muted: (row: Row) => boolean;
  queue?: ListQueue;
  /** Stands where the queues do in a list that has none. */
  lead?: ReactNode;
  /** The range its button shows. */
  range: ListRange;
  /** False while a range ends before it starts, which is not asked of the server. */
  valid: boolean;
  /** The isian of Saring. */
  filters: ReactNode;
  /** The filters set there, one chip each. */
  activeFilters: readonly ActiveFilter[];
  /** Whether anything narrows the list: a queue and the dates do too. */
  filtered: boolean;
  onClear: () => void;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  /** Of a list the server searches. */
  search?:
    | (ListSearchControl & {
        /** A date range is set, which the search does not use. */
        datesIgnored: boolean;
        /** Lifts the queue and the filters, where they may hide what is searched. */
        onWiden?: () => void;
      })
    | undefined;
  sort?: ListSort | undefined;
  /** What the list adds up over every page: the columns summed, by key, and how many they are. */
  sums?: ListSums | undefined;
  /** What can be done to the list as a whole, before the way to make a new one. */
  actions?: ReactNode;
  /** What an action on the list answers, under its title. */
  answers?: ReactNode;
  /** Of a list whose rows can be chosen. */
  selection?:
    | (ListSelection<Row> & {
        /** Stands in place of the queues while rows are chosen. */
        bar: ReactNode;
      })
    | undefined;
}

export interface ListSums {
  counted: string;
  /** Formatted, by the key of the column each stands under. */
  amounts: Partial<Record<string, string>>;
}

/** The columns from the first one summed on, whose widths put each sum under its own. */
function fromFirstSummed<Column extends { key: string }>(
  columns: readonly Column[],
  amounts: ListSums['amounts'],
): readonly Column[] {
  const first = columns.findIndex(({ key }) => amounts[key] !== undefined);
  return first === -1 ? [] : columns.slice(first);
}

/**
 * The name columns of a table stand equally wide (ListTable), so what one of them keeps, or
 * `least`, each of them keeps.
 */
function sharingNameRoom<Row>(
  columns: readonly ListColumn<Row>[],
  least = 0,
): readonly ListColumn<Row>[] {
  const most = Math.max(
    least,
    ...columns.map((column) => (column.width === 'name' ? (column.least ?? 0) : 0)),
  );
  return columns.map((column) => (column.width === 'name' ? { ...column, least: most } : column));
}

/**
 * A list of documents, as tall as the window and as wide as the page: its title and way to make a
 * new one, its queues and filters, the rows, which alone scroll, and its foot. Its columns and how
 * close its rows stand are the User's to set.
 */
export function ListPage<Row extends { id: string }>({
  list,
  help = messages.help.list,
  text: own,
  loadFailed,
  create,
  notice,
  query,
  columns,
  detail,
  muted,
  queue,
  lead,
  range,
  valid,
  filters,
  activeFilters,
  filtered,
  onClear,
  page,
  pageSize,
  onPage,
  search,
  sort,
  sums,
  actions,
  answers,
  selection,
}: ListPageProps<Row>) {
  const filterButtonId = useId();
  usePageHelp(help);
  const searchId = useId();
  const widths = useListWidths();
  const cellPadding = useListCellPadding();
  const tight = useMediaQuery(windowQueries.below1366);
  const roomed = useMemo(
    () =>
      columns.map((column) =>
        tight && column.keepsName === true ? { ...column, least: listNameLeast } : column,
      ),
    [columns, tight],
  );
  const sorted = sort?.value.replace(/^-/, '');
  const [rowsBox, scrollbar, boxWidth] = useScrollbarRoom();
  const pageRows = valid ? listRows(query) : undefined;
  const need = useColumnNeed(roomed, valid ? query : undefined, sums?.amounts);
  const view = useListView(
    list,
    sharingNameRoom(roomed).map(({ yields, ...column }) => ({
      ...column,
      width: columnWidth(widths, column),
      // A date the rows can be put in order of is not hidden where the table scrolls anyway.
      stays: column.stays === true || column.sortKey !== undefined,
      // The column the rows stand in order of does not give way: the next one does (#765).
      ...(yields !== undefined &&
        (sorted === undefined || column.sortKey !== sorted) && { yields }),
    })),
    selection === undefined ? 0 : widths.check,
    { inside: boxWidth, outside: boxWidth + scrollbar, need },
  );
  const shownKeys = columns.flatMap(({ key }) => (view.shows(key) ? [key] : [])).join(' ');
  const { cramped } = view;
  // The same array until a column comes or goes, so the table is not drawn again for nothing. In a
  // cramped window the table scrolls sideways anyway, so its party keeps a name of 25 letters.
  const shownColumns = useMemo(() => {
    const shown = roomed.filter(({ key }) => shownKeys.split(' ').includes(key));
    const party = shown.some(({ width, always }) => width === 'name' && always === true);
    return sharingNameRoom(shown, cramped && party ? listNameLeast : 0);
  }, [roomed, shownKeys, cramped]);
  const fittedColumns = useFittedColumns(shownColumns, pageRows, {
    boxWidth,
    sums: sums?.amounts,
    beside: selection === undefined ? 0 : widths.check,
  });
  const keepFocus = useKeepFocusInPage();
  // A button that clears the search leaves the page with the focus, which goes to the search.
  const keepFocusInSearch = useKeepFocusInPage(searchId);
  const total = valid ? (query.data?.total ?? 0) : 0;
  // Six queues, which only a Faktur that needs an Approval has (#678), fill their line below
  // 1366px: the dates, Saring and Kolom then stand by the search, not on a line of their own
  // (#780). Below 1200px the title has no room for them either.
  const six = (queue?.options.length ?? 0) >= 6;
  const crowded = useMediaQuery(windowQueries.below1440) && six;
  const small = useMediaQuery(below1200Query);
  const titled = six && tight && !small;
  const choosing = selection !== undefined && selection.keys.length > 0;
  const word = search?.word.trim() ?? '';
  const unfiltered = own.emptyQueue ?? own.empty;
  const empty = word !== '' ? text.noMatch(word) : filtered ? own.emptyFiltered : unfiltered;

  const controls = (
    <ListControls
      range={range}
      rangeIgnored={word !== ''}
      short={crowded}
      filters={filters}
      filterButtonId={filterButtonId}
      onClear={onClear}
      filtered={activeFilters.length > 0}
      columns={columns}
      view={view}
      titled={titled}
    />
  );

  return (
    <Page
      fill
      title={own.title}
      search={
        titled ? (
          <div className={styles.finding} data-shrinks="">
            {search !== undefined && <ListSearch id={searchId} list={own.title} {...search} />}
            {controls}
          </div>
        ) : (
          search !== undefined && <ListSearch id={searchId} list={own.title} {...search} />
        )
      }
      actions={
        <>
          {actions}
          {create !== undefined && (
            <ButtonLink primary icon={<PlusIcon aria-hidden />} {...create}>
              {own.create}
            </ButtonLink>
          )}
        </>
      }
    >
      {notice !== undefined && (
        <div className={styles.notice}>
          <SuccessMessage message={notice} />
        </div>
      )}
      {answers}
      {/* Both in one place, so choosing a row does not move the rows under the pointer. */}
      <div className={styles.bars}>
        <div {...(choosing && { style: { visibility: 'hidden' } })}>
          <ListBar queue={queue} lead={lead}>
            {!titled && controls}
          </ListBar>
        </div>
        {choosing && selection.bar}
      </div>
      <FilterChips filters={activeFilters} focusTo={filterButtonId} onClear={onClear} />
      {word !== '' && search?.datesIgnored === true && (
        <Typography.Text type="secondary" className={styles.notice ?? ''}>
          {text.datesIgnored}
        </Typography.Text>
      )}
      <p className={styles.printed}>
        {[
          queue?.options.find(({ value }) => value === queue.value)?.label,
          word === '' ? undefined : text.filterValue(text.searchLabel(own.title), word),
          text.filterValue(
            range.label,
            word === ''
              ? formatDateRange(range.from.value, range.to.value)
              : formatDateRange('', ''),
          ),
          ...activeFilters.map(({ label, value }) => text.filterValue(label, value)),
        ]
          .filter((part) => part !== undefined)
          .join(' · ')}
      </p>
      {!valid && (
        <Alert
          type="warning"
          showIcon
          className={styles.notice ?? ''}
          title={messages.documentForm.invalidRange}
        />
      )}
      <LoadedContent fill message={loadFailed} query={query}>
        {(busy) => {
          const rows = valid ? listRows(query) : [];
          const loading = valid && busy;
          if (rows?.length === 0 && !loading) {
            // Its last document may have left the list, such as one posted from Menunggu Posting.
            if (total > 0) {
              return (
                <CenteredNotice
                  Icon={TrayIcon}
                  action={
                    <span ref={keepFocus}>
                      <Button
                        onClick={() => {
                          onPage(Math.ceil(total / pageSize));
                        }}
                      >
                        {text.lastPage}
                      </Button>
                    </span>
                  }
                >
                  {text.emptyPage}
                </CenteredNotice>
              );
            }
            if (search !== undefined && word !== '') {
              return (
                <CenteredNotice
                  Icon={MagnifyingGlassIcon}
                  hint={search.onWiden ? text.noMatchNarrowedHint : text.noMatchHint}
                  action={
                    <Space wrap ref={keepFocusInSearch}>
                      {search.onWiden && (
                        <Button onClick={search.onWiden}>{text.widenSearch}</Button>
                      )}
                      <Button
                        onClick={() => {
                          search.onSearch('');
                        }}
                      >
                        {text.clearSearch}
                      </Button>
                    </Space>
                  }
                >
                  {empty}
                </CenteredNotice>
              );
            }
            return filtered ? (
              <CenteredNotice
                Icon={FunnelIcon}
                action={
                  <span ref={keepFocus}>
                    <Button onClick={onClear}>{messages.documentForm.clearFilters}</Button>
                  </span>
                }
              >
                {empty}
              </CenteredNotice>
            ) : (
              <CenteredNotice
                Icon={TrayIcon}
                {...(create !== undefined &&
                  own.create !== undefined &&
                  own.emptyQueue === undefined && { hint: text.createHint(own.create) })}
              >
                {empty}
              </CenteredNotice>
            );
          }
          return (
            <>
              <ListTable
                label={own.title}
                rows={rows}
                loading={loading}
                columns={fittedColumns}
                rowHeight={view.rows}
                detail={detail}
                muted={muted}
                sort={sort}
                boxRef={rowsBox}
                selection={selection}
              />
              {total > 0 && (
                <ListFoot
                  page={page}
                  pageSize={pageSize}
                  total={total}
                  totalText={own.total}
                  onPage={onPage}
                  checkWidth={selection === undefined ? undefined : widths.check}
                  totals={
                    sums === undefined
                      ? undefined
                      : {
                          counted: sums.counted,
                          codeWidth: columnWidth(widths, fittedColumns[0] ?? { width: 'code' }),
                          cellPadding,
                          scrollbar,
                          // From the first summed column on, so each sum stands under its own.
                          figures: fromFirstSummed(fittedColumns, sums.amounts).map((column) => {
                            const amount = sums.amounts[column.key];
                            return {
                              label: column.title,
                              amount: amount === undefined ? undefined : <Amount shown={amount} />,
                              width: columnWidth(widths, column),
                            };
                          }),
                        }
                  }
                />
              )}
            </>
          );
        }}
      </LoadedContent>
      <ResultAnnouncement query={query} total={own.total} empty={empty} />
    </Page>
  );
}
