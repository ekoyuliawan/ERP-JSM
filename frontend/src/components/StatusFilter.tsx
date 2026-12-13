import { Radio } from 'antd';
import { useId } from 'react';

import { messages } from '../lib/messages';
import { type RecordStatus, recordStatuses } from '../lib/recordSearch';

const text = messages.statusFilter;

interface StatusFilterProps {
  value: RecordStatus;
  /** Called with the status chosen; a different filter has different pages. */
  onChange: (status: RecordStatus) => void;
}

/** The Semua / Aktif / Nonaktif filter of a master list, labelled "Status". */
export function StatusFilter({ value, onChange }: StatusFilterProps) {
  const labelId = useId();
  return (
    <>
      <span id={labelId}>{text.label}</span>
      <Radio.Group
        aria-labelledby={labelId}
        optionType="button"
        value={value}
        onChange={(event) => {
          const status = recordStatuses.find((candidate) => candidate === event.target.value);
          if (status !== undefined) {
            onChange(status);
          }
        }}
        options={recordStatuses.map((status) => ({ value: status, label: text[status] }))}
      />
    </>
  );
}
