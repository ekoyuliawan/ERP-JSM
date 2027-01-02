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
  /** False where the list always has a range, so Semua tanggal would lift nothing. */
  liftable?: boolean;
}

interface ListRangeFilterProps {
  range: ListRange;
  /** With Semua tanggal under it, which lifts the range as a whole. */
  liftable?: boolean;
}

/** The two dates of a range and its Bulan ini and Bulan lalu. */
export function ListRangeFilter({ range, liftable = false }: ListRangeFilterProps) {
  // Counts presses of a button that sets both ends, which replaces whatever they hold.
  const [filled, setFilled] = useState(0);
  const set = (from: string, to: string) => {
    setFilled((times) => times + 1);
    range.onChange({ from, to });
  };
  return (
    <>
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
        onRange={set}
      />
      {liftable && (
        <Button
          block
          onClick={() => {
            set('', '');
          }}
        >
          {messages.documentList.allDates}
        </Button>
      )}
    </>
  );
}
