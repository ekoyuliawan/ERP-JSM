import { CalendarBlankIcon } from '@phosphor-icons/react/dist/csr/CalendarBlank';
import { ColumnsIcon } from '@phosphor-icons/react/dist/csr/Columns';
import { FunnelIcon } from '@phosphor-icons/react/dist/csr/Funnel';
import { Button, Checkbox, ConfigProvider, Form, Radio } from 'antd';
import type { KeyboardEvent, ReactNode } from 'react';

import { useHasArrived } from '../hooks/useHasArrived';
import type { ListViewControl } from '../hooks/useListView';
import { formatDateRange, formatShortDateRange } from '../lib/dates';
import { rowHeights } from '../lib/listView';
import { workScrollerId } from '../lib/pageScroller';
import { messages } from '../lib/messages';
import { listBarTheme } from '../theme';
import { FilterPanel } from './FilterPanel';
import styles from './ListBar.module.css';
import { type ListRange, ListRangeFilter } from './ListRange';
import { PanelButton } from './PanelButton';

const text = messages.documentList;

/** One kind of work, with how many documents wait in it where the list counts them. */
export interface ListQueueOption {
  value: string;
  label: string;
  /** Present, though undefined while loading, in a list that counts its queues. */
  count?: number | undefined;
  /** Its count is one to act on, such as the overdue. */
  alert?: boolean;
}

/** The kinds of work waiting in a list, one of which it shows. */
export interface ListQueue {
  value: string;
  options: ListQueueOption[];
  onChange: (value: string) => void;
  /** The list failed to load: a count not known stays away rather than seem on its way. */
  failed?: boolean;
  /** The counts are on their way. */
  counting?: boolean;
}

interface QueueTabsProps extends ListQueue {
  /** Names the group for a screen reader. */
  label: string;
}

interface ListBarProps {
  queue?: ListQueue | undefined;
  /** Stands where the queues do in a list that has none. */
  lead?: ReactNode;
  /** The list's controls, where the title has no room to take them (ListControls). */
  children?: ReactNode;
}

/** Over a list's table: its queues, its dates, its other filters, and how the table looks. */
export function ListBar({ queue, lead, children }: ListBarProps) {
  return (
    <ConfigProvider theme={listBarTheme}>
      <div className={styles.bar}>
        {queue !== undefined && <QueueTabs label={text.queues} {...queue} />}
        {lead !== undefined && <div className={styles.lead}>{lead}</div>}
        {children}
      </div>
    </ConfigProvider>
  );
}

interface ListControlsProps {
  range: ListRange;
  /** The range does not narrow the list now, which the button says. */
  rangeIgnored?: boolean;
  /** The range's button says its dates in their short form, which takes less room. */
  short: boolean;
  /** The isian of Saring, and the id of its button. */
  filters: ReactNode;
  filterButtonId: string;
  /** Lifts every filter of Saring at once. */
  onClear: () => void;
  /** Some filter narrows the list, so there is one to lift. */
  filtered: boolean;
  columns: readonly { key: string; title: string; always?: boolean }[];
  view: ListViewControl;
  /** Beside the title's search rather than at the end of the list's bar. */
  titled: boolean;
}

/** The dates of a list, Saring, and how the table looks. */
export function ListControls({
  range,
  rangeIgnored = false,
  short,
  filters,
  filterButtonId,
  onClear,
  filtered,
  columns,
  view,
  titled,
}: ListControlsProps) {
  const format = short ? formatShortDateRange : formatDateRange;
  const dates = rangeIgnored ? format('', '') : format(range.from.value, range.to.value);
  return (
    <div className={titled ? styles.titled : styles.controls}>
      <PanelButton
        className={styles.dates ?? ''}
        icon={<CalendarBlankIcon aria-hidden />}
        label={range.label}
        buttonLabel={text.filterValue(range.label, dates)}
        panel={
          <FilterPanel>
            <ListRangeFilter range={range} liftable={range.liftable ?? true} />
          </FilterPanel>
        }
      >
        {dates}
      </PanelButton>
      <PanelButton
        id={filterButtonId}
        icon={<FunnelIcon aria-hidden />}
        label={text.filterTitle}
        panel={
          <FilterPanel
            title={text.filterTitle}
            foot={
              <Button
                type="link"
                size="small"
                className={styles.clear ?? ''}
                disabled={!filtered}
                onClick={onClear}
              >
                {text.clear}
              </Button>
            }
          >
            {filters}
          </FilterPanel>
        }
      >
        {text.filter}
      </PanelButton>
      <PanelButton
        type="text"
        icon={<ColumnsIcon aria-hidden />}
        label={text.view}
        buttonLabel={text.view}
        panel={<ViewPanel columns={columns} view={view} />}
      />
    </div>
  );
}

/** The few views of a list, such as its queues, named over a line as tabs are. */
export function QueueTabs({
  label,
  value,
  options,
  onChange,
  failed = false,
  counting = false,
}: QueueTabsProps) {
  // A count of three digits or more widens its tab, and moves those after it: the first time, the
  // tabs are shown once their counts are known, or none is on its way (#750).
  const counted = useHasArrived(
    !counting || options.every((queue) => !('count' in queue) || queue.count !== undefined),
  );
  return (
    <Radio.Group
      aria-label={label}
      className={styles.queues ?? ''}
      {...(!counted && { style: { visibility: 'hidden' } })}
      value={value}
      onChange={({ target }) => {
        onChange(String(target.value));
      }}
    >
      {options.map((queue) => {
        const { value: option, label: named, count, alert = false } = queue;
        const late = alert && count !== undefined && count > 0;
        return (
          <Radio.Button key={option} value={option} onKeyDown={toRows}>
            {named}
            {/* Its room is kept before it is known, so no tab moves when it arrives (#711). */}
            {'count' in queue && !(failed && count === undefined) && (
              <>
                {' '}
                <span
                  className={`${styles.count ?? ''} ${late ? (styles.alert ?? '') : ''}`}
                  {...(count === undefined && { 'aria-hidden': true })}
                >
                  {count === undefined ? '\u00a0' : text.count(count)}
                </span>
              </>
            )}
          </Radio.Button>
        );
      })}
    </Radio.Group>
  );
}

/**
 * ↑ and ↓ on a queue go to the rows, as the foot says they move among them (#778); ← and → change
 * the queue, as they do in any group of radios.
 */
function toRows(event: KeyboardEvent) {
  const { key, altKey, ctrlKey, metaKey, shiftKey } = event;
  if ((key !== 'ArrowUp' && key !== 'ArrowDown') || altKey || ctrlKey || metaKey || shiftKey) {
    return;
  }
  event.preventDefault();
  const box = document.getElementById(workScrollerId);
  const row =
    box?.querySelector<HTMLElement>('[data-row-stop][tabindex="0"]') ??
    box?.querySelector<HTMLElement>('tbody input:not(:disabled)');
  row?.focus({ preventScroll: true });
  row?.closest('tr')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** Which columns of a list are shown, and how close its rows stand. */
export function ViewPanel({ columns, view }: Pick<ListControlsProps, 'columns' | 'view'>) {
  return (
    <FilterPanel grouped>
      <Form.Item label={text.columns}>
        <div role="group" aria-label={text.columns} className={styles.columns}>
          {columns.map(({ key, title, always = false }) => (
            <Checkbox
              key={key}
              checked={view.shows(key)}
              disabled={always}
              onChange={({ target }) => {
                view.show(key, target.checked);
              }}
            >
              {title}
            </Checkbox>
          ))}
        </div>
      </Form.Item>
      <Form.Item label={text.rowHeight}>
        <Radio.Group
          aria-label={text.rowHeight}
          value={view.rows}
          options={rowHeights.map((value) => ({ value, label: text.rowHeights[value] }))}
          onChange={({ target }) => {
            const chosen = rowHeights.find((height) => height === target.value);
            if (chosen !== undefined) {
              view.setRows(chosen);
            }
          }}
        />
      </Form.Item>
    </FilterPanel>
  );
}
