import type { UseQueryResult } from '@tanstack/react-query';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { FunnelIcon } from '@phosphor-icons/react/dist/csr/Funnel';
import { TrayIcon } from '@phosphor-icons/react/dist/csr/Tray';
import { Alert, Button } from 'antd';
import { type ReactNode, useId, useMemo } from 'react';

import { useListWidths } from '../hooks/useContentTheme';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { useListView } from '../hooks/useListView';
import { formatDateRange } from '../lib/dates';
import { messages } from '../lib/messages';
import { listRows } from '../lib/queryState';
import type { Destination } from '../lib/sourceDocuments';
import { ButtonLink } from './ButtonLink';
import { CenteredNotice } from './CenteredNotice';
import type { ListColumn } from './documentColumns';
import { type ActiveFilter, FilterChips } from './FilterChips';
import { ListBar, type ListQueue } from './ListBar';
import { ListFoot } from './ListFoot';
import styles from './ListPage.module.css';
import type { ListRange } from './ListRange';
import { ListTable } from './ListTable';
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
  total: (total: number) => string;
  create: string;
}

interface ListPageProps<Row extends { id: string }> {
  /** Names the list where the browser keeps how the User set its columns and rows. */
  list: string;
  text: ListText;
  loadFailed: string;
  /** Where a new one is made; undefined for a User who may not. */
  create: Destination | undefined;
  /** What led here, such as a removed Draf. */
  notice?: string | undefined;
  query: UseQueryResult<{ items: Row[]; total: number }>;
  columns: readonly ListColumn<Row>[];
  detail: (row: Row) => Destination;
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
}

/**
 * A list of documents, as tall as the window and as wide as the page: its title and way to make a
 * new one, its queues and filters, the rows, which alone scroll, and its foot. Its columns and how
 * close its rows stand are the User's to set.
 */
export function ListPage<Row extends { id: string }>({
  list,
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
}: ListPageProps<Row>) {
  const filterButtonId = useId();
  const widths = useListWidths();
  const view = useListView(
    list,
    columns.map((column) => ({ ...column, width: widths[column.width] })),
  );
  const shownKeys = columns.flatMap(({ key }) => (view.shows(key) ? [key] : [])).join(' ');
  // The same array until a column comes or goes, so the table is not drawn again for nothing.
  const shownColumns = useMemo(
    () => columns.filter(({ key }) => shownKeys.split(' ').includes(key)),
    [columns, shownKeys],
  );
  const keepFocus = useKeepFocusInPage();
  const total = valid ? (query.data?.total ?? 0) : 0;
  const empty = filtered ? own.emptyFiltered : own.empty;

  return (
    <Page
      fill
      title={own.title}
      actions={
        create !== undefined && (
          <ButtonLink primary icon={<PlusIcon aria-hidden />} {...create}>
            {own.create}
          </ButtonLink>
        )
      }
    >
      {notice !== undefined && (
        <div className={styles.notice}>
          <SuccessMessage message={notice} />
        </div>
      )}
      <ListBar
        queue={queue}
        lead={lead}
        range={range}
        filters={filters}
        filterButtonId={filterButtonId}
        columns={columns}
        view={view}
      />
      <FilterChips filters={activeFilters} focusTo={filterButtonId} onClear={onClear} />
      <p className={styles.printed}>
        {[
          queue?.options.find(({ value }) => value === queue.value)?.label,
          text.filterValue(range.label, formatDateRange(range.from.value, range.to.value)),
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
                {...(create !== undefined && { hint: text.createHint(own.create) })}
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
                columns={shownColumns}
                rowHeight={view.rows}
                detail={detail}
                muted={muted}
              />
              {total > 0 && (
                <ListFoot
                  page={page}
                  pageSize={pageSize}
                  total={total}
                  totalText={own.total}
                  onPage={onPage}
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
