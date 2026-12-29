import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';

import { messages } from '../lib/messages';
import styles from './BalanceStatus.module.css';
import { UnlabelledField } from './FilterRow';

/** Whether the two sides of a report agree, standing among the isian of its filter row. */
export function BalanceStatus({ balanced }: { balanced: boolean }) {
  const Icon = balanced ? CheckCircleIcon : WarningCircleIcon;
  return (
    <UnlabelledField>
      {/* Paper keeps it, though the isian around it stay behind (ReportPage). */}
      <span
        data-paper
        className={`${styles.status ?? ''} ${(balanced ? styles.balanced : styles.unbalanced) ?? ''}`}
      >
        <Icon aria-hidden />
        {balanced ? messages.reports.balanced : messages.reports.unbalanced}
      </span>
    </UnlabelledField>
  );
}
