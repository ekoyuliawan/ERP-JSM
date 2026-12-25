import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { CircleDashedIcon } from '@phosphor-icons/react/dist/csr/CircleDashed';

import type { BankReconciliation } from '../lib/api/client';
import { messages } from '../lib/messages';
import { StatusLabel } from './StatusLabel';

const looks = {
  DRAFT: { Icon: CircleDashedIcon, tone: 'draft' },
  COMPLETED: { Icon: CheckCircleIcon, tone: 'posted' },
} as const satisfies Record<BankReconciliation['status'], object>;

/** Where a reconciliation stands: Draf or Selesai. */
export function BankReconciliationStatusLabel({
  status,
}: {
  status: BankReconciliation['status'];
}) {
  return (
    <StatusLabel {...looks[status]} status={status}>
      {messages.bankReconciliations.status[status]}
    </StatusLabel>
  );
}
