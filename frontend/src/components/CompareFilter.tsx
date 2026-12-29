import { Form } from 'antd';

import { messages } from '../lib/messages';
import styles from './FilterRow.module.css';
import { SelectInput } from './SelectInput';

const text = messages.reports;

interface CompareFilterProps {
  id: string;
  /** What the report can be compared with. */
  option: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** What a statement is set beside, if anything. */
export function CompareFilter({ id, option, checked, onChange }: CompareFilterProps) {
  return (
    <Form.Item label={text.compareLabel} htmlFor={id}>
      <SelectInput
        id={id}
        aria-label={text.compareLabel}
        className={styles.compare ?? ''}
        popupMatchSelectWidth={false}
        showSearch={false}
        value={checked ? 'yes' : 'no'}
        options={[
          { value: 'no', label: text.notCompared },
          { value: 'yes', label: option },
        ]}
        onChange={(value) => {
          onChange(value === 'yes');
        }}
      />
    </Form.Item>
  );
}
