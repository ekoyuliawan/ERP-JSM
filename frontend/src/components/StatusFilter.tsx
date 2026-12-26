import { Form } from 'antd';

import { messages } from '../lib/messages';
import { type RecordStatus, recordStatuses } from '../lib/recordSearch';
import styles from './FilterRow.module.css';
import { SelectInput } from './SelectInput';

const text = messages.statusFilter;

const options = recordStatuses.map((status) => ({ value: status, label: text[status] }));

interface StatusFilterProps {
  id: string;
  value: RecordStatus;
  /** Called with the status the User chose. */
  onChange: (status: RecordStatus) => void;
}

/** The Semua / Aktif / Nonaktif filter of a master list, labelled "Status". */
export function StatusFilter({ id, value, onChange }: StatusFilterProps) {
  return (
    <Form.Item label={text.label} htmlFor={id}>
      <SelectInput<RecordStatus>
        id={id}
        aria-label={text.label}
        className={styles.status ?? ''}
        value={value}
        options={options}
        onChange={onChange}
      />
    </Form.Item>
  );
}
