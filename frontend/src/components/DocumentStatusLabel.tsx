import { ArrowCircleUpIcon } from '@phosphor-icons/react/dist/csr/ArrowCircleUp';
import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { CircleDashedIcon } from '@phosphor-icons/react/dist/csr/CircleDashed';
import { ProhibitIcon } from '@phosphor-icons/react/dist/csr/Prohibit';
import { SealCheckIcon } from '@phosphor-icons/react/dist/csr/SealCheck';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';

import type { ApprovalState, DocumentStatus } from '../lib/api/client';
import { messages } from '../lib/messages';
import { StatusLabel } from './StatusLabel';

const looks = {
  DRAFT: { Icon: CircleDashedIcon, tone: 'draft' },
  SUBMITTED: { Icon: ArrowCircleUpIcon, tone: 'submitted', solid: true },
  POSTED: { Icon: CheckCircleIcon, tone: 'posted', solid: true },
  VOIDED: { Icon: ProhibitIcon, tone: 'voided' },
} as const satisfies Record<DocumentStatus, object>;

/**
 * A document's Document Status: an icon and its name, the same for every kind of document. A list
 * says of a Draf sent back that it was, which waits for someone.
 */
export function DocumentStatusLabel({
  status,
  returned = false,
  provisional = false,
  approval,
}: {
  status: DocumentStatus;
  /** Of a Diajukan one whose kind needs an Approval: once it has one, it reads Disetujui. */
  approval?: ApprovalState | undefined;
  returned?: boolean | undefined;
  /** A list says of a Draf saved incomplete that it is, unless it says it was sent back. */
  provisional?: boolean | undefined;
}) {
  if (returned && status === 'DRAFT') {
    return (
      <StatusLabel Icon={ArrowUUpLeftIcon} tone="attention" status={status}>
        {messages.sourceDocument('').returnedLabel}
      </StatusLabel>
    );
  }
  if (provisional && status === 'DRAFT') {
    return (
      <StatusLabel {...looks.DRAFT} status={status}>
        {messages.documentForm.incompleteLabel}
      </StatusLabel>
    );
  }
  if (approval === 'APPROVED' && status === 'SUBMITTED') {
    return (
      <StatusLabel {...looks.SUBMITTED} Icon={SealCheckIcon} status={status}>
        {messages.sourceDocument('').approvedLabel}
      </StatusLabel>
    );
  }
  return (
    <StatusLabel {...looks[status]} status={status}>
      {messages.documentStatus[status]}
    </StatusLabel>
  );
}

/** Beside a document's status, on its page: it is a Draf that cannot be submitted yet. */
export function IncompleteLabel() {
  return (
    <StatusLabel Icon={WarningCircleIcon} tone="attention">
      {messages.documentForm.incompleteLabel}
    </StatusLabel>
  );
}
