import { CheckOutlined } from '@ant-design/icons';
import { Button, Flex, Form, theme } from 'antd';

import { useDraftOver } from '../hooks/useDraftOver';
import { isDate, monthRange, today } from '../lib/dates';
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
  // What was typed that is no date, while the filter stays as it was then.
  const [unreadable, setUnreadable] = useDraftOver(value);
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
            setUnreadable(undefined);
            onChange(next);
          } else {
            setUnreadable(next);
          }
        }}
      />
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

/** Bulan ini and Bulan lalu beside a date range: each fills both ends, and pressed again lifts it. */
export function MonthPresets({ label, from, to, onChange }: MonthPresetsProps) {
  const { token } = theme.useToken();
  return (
    <Form.Item>
      <Flex role="group" aria-label={label} gap={token.marginXXS}>
        {presets.map(({ name, back }) => {
          const month = monthRange(today(), back);
          const pressed = from === month.from && to === month.to;
          return (
            <Button
              key={back}
              aria-pressed={pressed}
              // Teal and a tick, so it does not rest on colour alone.
              {...(pressed && {
                color: 'primary',
                variant: 'outlined',
                icon: <CheckOutlined aria-hidden />,
              })}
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
