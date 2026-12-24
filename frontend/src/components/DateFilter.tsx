import { Form } from 'antd';
import { useState } from 'react';

import { isDate } from '../lib/dates';
import { messages } from '../lib/messages';
import type { ReportRange } from '../lib/reportSearch';
import { DateInput } from './DateInput';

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

/** A date that filters a list or a report, labelled in its filter row. */
export function DateFilter({ id, label, value, onChange, error }: DateFilterProps) {
  // What was typed that is no date, over `of`, the date filtered on then.
  const [refused, setRefused] = useState<{ text: string; of: string }>();
  const unreadable = refused?.of === value ? refused.text : undefined;
  const help = unreadable === undefined ? error : messages.date.unreadable;
  const helpId = `${id}-help`;
  return (
    <Form.Item
      label={label}
      htmlFor={id}
      validateStatus={help === undefined ? '' : 'error'}
      help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
    >
      <DateInput
        id={id}
        value={unreadable ?? value}
        aria-invalid={help !== undefined}
        {...(help === undefined ? {} : { 'aria-describedby': helpId })}
        onChange={(next) => {
          if (next === '' || isDate(next)) {
            setRefused(undefined);
            onChange(next);
          } else {
            setRefused({ text: next, of: value });
          }
        }}
      />
    </Form.Item>
  );
}

interface ReportRangeFilterProps {
  /** Makes the two inputs' ids unique on the page, e.g. "trial-balance". */
  idPrefix: string;
  range: ReportRange;
  onChange: (change: Partial<ReportRange>) => void;
}

/** The Dari tanggal and Sampai tanggal a report covers, in its filter row. */
export function ReportRangeFilter({ idPrefix, range, onChange }: ReportRangeFilterProps) {
  return (
    <>
      <DateFilter
        id={`${idPrefix}-date-from`}
        label={messages.reports.dateFromLabel}
        value={range.date_from}
        onChange={(date) => {
          onChange({ date_from: date });
        }}
      />
      <DateFilter
        id={`${idPrefix}-date-to`}
        label={messages.reports.dateToLabel}
        value={range.date_to}
        onChange={(date) => {
          onChange({ date_to: date });
        }}
      />
    </>
  );
}
