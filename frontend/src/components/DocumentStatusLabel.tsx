import { ArrowCircleUpIcon } from '@phosphor-icons/react/dist/csr/ArrowCircleUp';
import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { CircleDashedIcon } from '@phosphor-icons/react/dist/csr/CircleDashed';
import { ProhibitIcon } from '@phosphor-icons/react/dist/csr/Prohibit';
import { SealCheckIcon } from '@phosphor-icons/react/dist/csr/SealCheck';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';

import type { DocumentStatus } from '../lib/api/client';
import { documentStanding, type Standing } from '../lib/documentStatus';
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
export function DocumentStatusLabel(standing: Standing) {
  const { status } = standing;
  const { kind, name } = documentStanding(standing);
  const look = {
    returned: { Icon: ArrowUUpLeftIcon, tone: 'attention' as const },
    incomplete: looks.DRAFT,
    approved: { ...looks.SUBMITTED, Icon: SealCheckIcon },
    plain: looks[status],
  }[kind];
  return (
    <StatusLabel {...look} status={status}>
      {name}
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
