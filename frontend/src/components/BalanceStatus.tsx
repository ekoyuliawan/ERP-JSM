import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { Form } from 'antd';

import { messages } from '../lib/messages';
import styles from './BalanceStatus.module.css';

/** Whether the two sides of a report agree, standing among the isian of its filter row. */
export function BalanceStatus({ balanced }: { balanced: boolean }) {
  const Icon = balanced ? CheckCircleIcon : WarningCircleIcon;
  return (
    // The blank label keeps it level with the isian beside it, whose labels are above them.
    <Form.Item label={'\u00a0'}>
      <span
        className={`${styles.status ?? ''} ${(balanced ? styles.balanced : styles.unbalanced) ?? ''}`}
      >
        <Icon aria-hidden />
        {balanced ? messages.reports.balanced : messages.reports.unbalanced}
      </span>
    </Form.Item>
  );
}
