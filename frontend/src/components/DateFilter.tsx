import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { Button, Flex, Form, theme, Typography } from 'antd';
import { Fragment } from 'react';

import { useDraftOver } from '../hooks/useDraftOver';
import { isDate, monthRange, today } from '../lib/dates';
import { messages } from '../lib/messages';
import type { ReportRange } from '../lib/reportSearch';
import { DateInput } from './DateInput';
import styles from './DateFilter.module.css';
import invalidFocus from './InvalidFocus.module.css';

interface DateFilterProps {
  id: string;
  label: string;
  /** The API date filtered on, or empty. */
  value: string;
  /** Called with an API date or empty; what is no date stays in the input and is not passed on. */
  onChange: (date: string) => void;
  /** Why the report refuses the date, e.g. from the server. */
  error?: string;
}

/** A date filter's text and message: what is typed that is no date stays, and filters nothing. */
function useDateText({ value, onChange, error }: Omit<DateFilterProps, 'id' | 'label'>) {
  // What was typed that is no date, while the filter stays as it was then.
  const [unreadable, setUnreadable] = useDraftOver(value);
  return {
    text: unreadable ?? value,
    message: unreadable === undefined ? error : messages.date.unreadable,
    change: (next: string) => {
      if (next === '' || isDate(next)) {
        setUnreadable(undefined);
        onChange(next);
      } else {
        setUnreadable(next);
      }
    },
  };
}

/** A date that filters a list or a report, labelled in its filter row. */
export function DateFilter({ id, label, ...filter }: DateFilterProps) {
  const { text, message, change } = useDateText(filter);
  const helpId = `${id}-help`;
  return (
    <Form.Item
      label={label}
      htmlFor={id}
      validateStatus={message === undefined ? '' : 'error'}
      help={message === undefined ? undefined : <span id={helpId}>{message}</span>}
    >
      <DateInput
        id={id}
        value={text}
        aria-invalid={message !== undefined}
        {...(message === undefined ? {} : { 'aria-describedby': helpId })}
        onChange={change}
      />
    </Form.Item>
  );
}

/** One end of a range: `label` names its input, and `placeholder` stands in it while empty. */
type RangeEnd = DateFilterProps & { placeholder: string };

interface DateRangeFilterProps {
  /** What the range is of, e.g. "Jatuh tempo". */
  label: string;
  from: RangeEnd;
  to: RangeEnd;
  /** Bulan ini or Bulan lalu fills both ends at once, or lifts them. */
  onRange: (from: string, to: string) => void;
  /** A new one drops what was typed that is no date, which the values alone do not say. */
  resetKey: string;
}

/** The two dates of a range as one isian, under one label. */
export function DateRangeFilter({ onRange, resetKey, ...range }: DateRangeFilterProps) {
  return (
    <div className={styles.range}>
      {/* Before the inputs, as they stand above them, so Tab reaches them in that order. */}
      <div className={styles.presets}>
        <MonthPresets
          label={range.label}
          from={range.from.value}
          to={range.to.value}
          onChange={onRange}
        />
      </div>
      <RangeInputs key={resetKey} {...range} />
    </div>
  );
}

function RangeInputs({ label, from, to }: Pick<DateRangeFilterProps, 'label' | 'from' | 'to'>) {
  const start = useDateText(from);
  const end = useDateText(to);
  const inputs = [
    { ...from, ...start },
    { ...to, ...end },
  ];
  // Under both inputs, where a message has the width of the range.
  const shownMessages = [...new Set(inputs.flatMap(({ message }) => message ?? []))];
  const invalid = shownMessages.length > 0;
  const helpId = `${from.id}-help`;
  return (
    <Form.Item label={label} htmlFor={from.id}>
      <Flex
        align="center"
        gap="small"
        className={`${styles.ends ?? ''} ${invalidFocus.range ?? ''}`}
        data-invalid={invalid}
        // The range draws the one edge around both inputs, so it is marked and they are not.
        data-marks-invalid
      >
        {inputs.map(({ id, label: name, placeholder, text, message, change }, index) => (
          <Fragment key={id}>
            {index > 0 && (
              <span className={styles.dash} aria-hidden>
                –
              </span>
            )}
            <div className={styles.end}>
              <DateInput
                id={id}
                value={text}
                variant="borderless"
                aria-label={name}
                placeholder={placeholder}
                // One calendar mark for the range, at its end.
                {...(index === 0 && { suffixIcon: null })}
                aria-invalid={message !== undefined}
                {...(message !== undefined && { 'aria-describedby': helpId, status: 'error' })}
                onChange={change}
              />
            </div>
          </Fragment>
        ))}
      </Flex>
      {invalid && (
        <Typography.Text id={helpId} type="danger" className={styles.message ?? ''}>
          {shownMessages.join(' ')}
        </Typography.Text>
      )}
    </Form.Item>
  );
}

interface MonthPresetsProps {
  /** What the range is of, e.g. "Jatuh tempo": names the pair of buttons. */
  label: string;
  /** The API dates filtered on, or empty. */
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}

const presets = [
  { name: messages.documentForm.thisMonth, back: 0 },
  { name: messages.documentForm.lastMonth, back: 1 },
];

/** Bulan ini and Bulan lalu of a date range: each fills both ends, and pressed again lifts it. */
function MonthPresets({ label, from, to, onChange }: MonthPresetsProps) {
  const { token } = theme.useToken();
  return (
    <Flex role="group" aria-label={label} gap={token.marginXS}>
      {presets.map(({ name, back }) => {
        const month = monthRange(today(), back);
        const pressed = from === month.from && to === month.to;
        return (
          <Button
            key={back}
            type="link"
            size="small"
            className={styles.preset ?? ''}
            aria-pressed={pressed}
            // A tick and heavier letters, so it does not rest on colour alone.
            {...(pressed && { icon: <CheckIcon aria-hidden size="1em" /> })}
            onClick={() => {
              if (pressed) {
                onChange('', '');
              } else {
                onChange(month.from, month.to);
              }
            }}
          >
            {name}
          </Button>
        );
      })}
    </Flex>
  );
}

interface ReportRangeFilterProps {
  /** Makes the two inputs' ids unique on the page, e.g. "trial-balance". */
  idPrefix: string;
  range: ReportRange;
  onChange: (change: Partial<ReportRange>) => void;
}

/** The Periode a report covers: its Dari tanggal and Sampai tanggal as one isian. */
export function ReportRangeFilter({ idPrefix, range, onChange }: ReportRangeFilterProps) {
  return (
    <DateRangeFilter
      resetKey=""
      label={messages.reports.periodLabel}
      from={{
        id: `${idPrefix}-date-from`,
        label: messages.reports.dateFromLabel,
        placeholder: messages.documentForm.rangeFrom,
        value: range.date_from,
        onChange: (date) => {
          onChange({ date_from: date });
        },
      }}
      to={{
        id: `${idPrefix}-date-to`,
        label: messages.reports.dateToLabel,
        placeholder: messages.documentForm.rangeTo,
        value: range.date_to,
        onChange: (date) => {
          onChange({ date_to: date });
        },
      }}
      onRange={(date_from, date_to) => {
        onChange({ date_from, date_to });
      }}
    />
  );
}
