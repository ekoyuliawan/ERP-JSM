import { ArrowCircleUpIcon } from '@phosphor-icons/react/dist/csr/ArrowCircleUp';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { CircleDashedIcon } from '@phosphor-icons/react/dist/csr/CircleDashed';
import { ProhibitIcon } from '@phosphor-icons/react/dist/csr/Prohibit';

import type { DocumentStatus } from '../lib/api/client';
import { messages } from '../lib/messages';
import { StatusLabel } from './StatusLabel';

const looks = {
  DRAFT: { Icon: CircleDashedIcon, tone: 'draft' },
  SUBMITTED: { Icon: ArrowCircleUpIcon, tone: 'submitted', solid: true },
  POSTED: { Icon: CheckCircleIcon, tone: 'posted', solid: true },
  VOIDED: { Icon: ProhibitIcon, tone: 'voided' },
} as const satisfies Record<DocumentStatus, object>;

/** A document's Document Status: an icon and its name, the same for every kind of document. */
export function DocumentStatusLabel({ status }: { status: DocumentStatus }) {
  return (
    <StatusLabel {...looks[status]} status={status}>
      {messages.documentStatus[status]}
    </StatusLabel>
  );
}
