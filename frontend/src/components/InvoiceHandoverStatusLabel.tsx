import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { ClockIcon } from '@phosphor-icons/react/dist/csr/Clock';
import { XCircleIcon } from '@phosphor-icons/react/dist/csr/XCircle';

import type { InvoiceHandoverStatus } from '../lib/api/client';
import { messages } from '../lib/messages';
import { StatusLabel } from './StatusLabel';

const looks = {
  AWAITING: { Icon: ClockIcon, tone: 'submitted' },
  RECEIVED: { Icon: CheckCircleIcon, tone: 'posted' },
  CANCELLED: { Icon: XCircleIcon, tone: 'voided' },
} as const satisfies Record<InvoiceHandoverStatus, object>;

/** Where a Tanda Terima stands: Menunggu diterima, Diterima, or Dibatalkan. */
export function InvoiceHandoverStatusLabel({ status }: { status: InvoiceHandoverStatus }) {
  return (
    <StatusLabel {...looks[status]} status={status}>
      {messages.invoiceHandovers.status[status]}
    </StatusLabel>
  );
}
