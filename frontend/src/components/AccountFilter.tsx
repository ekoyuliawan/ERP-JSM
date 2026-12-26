import { Form } from 'antd';

import type { AccountRef } from '../lib/api/client';
import { messages } from '../lib/messages';
import { filterPopupWidth } from '../theme';
import styles from './FilterRow.module.css';
import { SelectInput } from './SelectInput';

const text = messages.reports;

interface AccountFilterProps {
  id: string;
  /** The id of the Account chosen, or empty while none is. */
  value: string;
  choices: readonly AccountRef[];
  loading: boolean;
  onChange: (accountId: string) => void;
}

/** The Akun whose ledger is shown. */
export function AccountFilter({ id, value, choices, loading, onChange }: AccountFilterProps) {
  return (
    <Form.Item label={text.accountLabel} htmlFor={id}>
      <SelectInput
        id={id}
        aria-label={text.accountLabel}
        className={styles.account ?? ''}
        popupMatchSelectWidth={filterPopupWidth}
        showSearch={{ optionFilterProp: 'label' }}
        loading={loading}
        placeholder={text.accountPlaceholder}
        value={value === '' ? null : value}
        options={choices.map((a) => ({ value: a.id, label: text.refLabel(a.code, a.name) }))}
        onChange={onChange}
      />
    </Form.Item>
  );
}
