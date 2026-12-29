import { Button } from 'antd';
import { useState } from 'react';

import { messages } from '../lib/messages';
import { DateRangeFilter } from './DateFilter';

/** A date range a list is filtered on: what it is of, its two ends, and how they change. */
export interface ListRange {
  label: string;
  from: { id: string; label: string; value: string };
  to: { id: string; label: string; value: string };
  onChange: (change: { from?: string; to?: string }) => void;
}

/** The two dates of a range and its Bulan ini and Bulan lalu. */
export function ListRangeFilter({ range }: { range: ListRange }) {
  // Counts presses of a button that fills both ends, which replaces whatever they hold.
  const [filled, setFilled] = useState(0);
  return (
    <DateRangeFilter
      resetKey={String(filled)}
      label={range.label}
      from={{
        ...range.from,
        placeholder: messages.documentForm.rangeFrom,
        onChange: (from) => {
          range.onChange({ from });
        },
      }}
      to={{
        ...range.to,
        placeholder: messages.documentForm.rangeTo,
        onChange: (to) => {
          range.onChange({ to });
        },
      }}
      onRange={(from, to) => {
        setFilled((times) => times + 1);
        range.onChange({ from, to });
      }}
    />
  );
}

/** The way to lift a range as a whole. */
export function AllDatesButton({ range }: { range: ListRange }) {
  return (
    <Button
      block
      onClick={() => {
        range.onChange({ from: '', to: '' });
      }}
    >
      {messages.documentList.allDates}
    </Button>
  );
}
