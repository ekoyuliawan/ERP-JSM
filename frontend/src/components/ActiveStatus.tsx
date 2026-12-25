import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { ProhibitIcon } from '@phosphor-icons/react/dist/csr/Prohibit';

import { StatusLabel } from './StatusLabel';

interface ActiveStatusProps {
  active: boolean;
  /** The words of the record's own messages, Aktif and Nonaktif. */
  text: { active: string; inactive: string };
}

/** Whether a record can still be picked for new work, as every list of records says it. */
export function ActiveStatus({ active, text }: ActiveStatusProps) {
  return active ? (
    <StatusLabel Icon={CheckCircleIcon} tone="posted">
      {text.active}
    </StatusLabel>
  ) : (
    <StatusLabel Icon={ProhibitIcon} tone="voided">
      {text.inactive}
    </StatusLabel>
  );
}
