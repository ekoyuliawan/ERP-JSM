import { Form } from 'antd';

import type { CostCenterRef } from '../lib/api/client';
import { messages } from '../lib/messages';
import { filterPopupWidth } from '../theme';
import styles from './FilterRow.module.css';
import { SelectInput } from './SelectInput';

const text = messages.reports;

interface CostCenterFilterProps {
  id: string;
  /** The id of the Cost Center filtered on, or empty for all. */
  value: string;
  choices: readonly CostCenterRef[];
  loading: boolean;
  onChange: (costCenterId: string) => void;
}

/** The Pusat Biaya a report is narrowed to. */
export function CostCenterFilter({ id, value, choices, loading, onChange }: CostCenterFilterProps) {
  return (
    <Form.Item label={text.costCenterLabel} htmlFor={id}>
      <SelectInput
        id={id}
        aria-label={text.costCenterLabel}
        className={styles.ref ?? ''}
        popupMatchSelectWidth={filterPopupWidth}
        allowClear
        placeholder={text.allCostCenters}
        loading={loading}
        value={value === '' ? null : value}
        options={choices.map((c) => ({ value: c.id, label: text.refLabel(c.code, c.name) }))}
        onChange={(costCenterId: string | null | undefined) => {
          onChange(costCenterId ?? '');
        }}
      />
    </Form.Item>
  );
}
